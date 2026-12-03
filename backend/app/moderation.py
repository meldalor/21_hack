import json
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from sqlalchemy import and_
from sqlalchemy.orm import Session

from app.models import PointTransaction, Submission, Task

load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)

KAZAN_TZ = timezone(timedelta(hours=3))
MIN_REPORT_LENGTH = 20
LOW_EFFORT_PATTERNS = {
    "ок",
    "окей",
    "сделал",
    "выполнил",
    "готово",
    "был",
    "участвовал",
    "тест",
    "123",
    "да",
    "+",
}
SPAM_KEYWORDS = ("казино", "крипто", "ставк", "кредит без", "купите прямо сейчас", "паспорт", "снилс")

_token_cache: dict[str, Any] = {"token": None, "expires_at": 0.0}


def _tokenize(text: str) -> set[str]:
    words = re.findall(r"[а-яёa-z0-9]{3,}", text.lower())
    return set(words)


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    union = a | b
    return len(a & b) / len(union) if union else 0.0


def _get_gigachat_token() -> str | None:
    auth_key = os.getenv("GIGACHAT_AUTH_KEY", "").strip()
    if not auth_key:
        return None
    now = time.time()
    if _token_cache["token"] and now < _token_cache["expires_at"] - 60:
        return _token_cache["token"]

    scope = os.getenv("GIGACHAT_SCOPE", "GIGACHAT_API_PERS").strip()
    try:
        with httpx.Client(verify=False, timeout=8.0) as client:
            resp = client.post(
                "https://ngw.devices.sberbank.ru:9443/api/v2/oauth",
                headers={
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Accept": "application/json",
                    "RqUID": str(uuid.uuid4()),
                    "Authorization": f"Basic {auth_key}",
                },
                data={"scope": scope},
            )
            resp.raise_for_status()
            payload = resp.json()
            token = payload.get("access_token")
            expires_ms = payload.get("expires_at", (now + 1500) * 1000)
            if token:
                _token_cache["token"] = token
                _token_cache["expires_at"] = float(expires_ms) / 1000.0
                return token
    except Exception:
        return None
    return None


def _call_gigachat_json(system_prompt: str, user_prompt: str) -> dict[str, Any] | None:
    token = _get_gigachat_token()
    if not token:
        return None
    model = os.getenv("GIGACHAT_MODEL", "GigaChat").strip()
    try:
        with httpx.Client(verify=False, timeout=12.0) as client:
            resp = client.post(
                "https://gigachat.devices.sberbank.ru/api/v1/chat/completions",
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Authorization": f"Bearer {token}",
                },
                json={
                    "model": model,
                    "temperature": 0.1,
                    "max_tokens": 350,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            match = re.search(r"\{.*\}", content, re.S)
            if match:
                return json.loads(match.group(0))
    except Exception:
        return None
    return None


def run_task_premoderation(db: Session, task: Task) -> dict[str, Any]:
    trace: list[dict[str, Any]] = []
    issues: list[str] = []

    # Step 1: check required fields, points (1..10000), deadline, location, criteria
    t0 = time.perf_counter()
    if len((task.title or "").strip()) < 5:
        issues.append("Слишком короткое название задания (рекомендуется от 5 символов).")
    if len((task.description or "").strip()) < 10:
        issues.append("Описание и цель задания стоит раскрыть подробнее.")
    if len((task.steps_instructions or "").strip()) < 10:
        issues.append("Порядок выполнения («Как выполнить задание») слишком краткий.")

    try:
        criteria = json.loads(task.criteria_json or "[]")
    except json.JSONDecodeError:
        criteria = []
    if not criteria and len((task.conditions or "").strip()) < 15:
        issues.append("Условия выполнения и критерии проверки описаны слишком кратко.")

    if task.points < 1 or task.points > 10000:
        issues.append("Количество баллов должно быть целым числом от 1 до 10 000.")

    deadline_raw = task.report_deadline_at or task.deadline
    try:
        parsed_dt = datetime.fromisoformat(deadline_raw)
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=KAZAN_TZ)
        if parsed_dt < datetime.now(KAZAN_TZ):
            issues.append("Срок выполнения и отправки отчёта уже прошёл (время Казани, UTC+3).")
    except ValueError:
        issues.append("Некорректный формат срока отправки отчёта.")

    if task.verification_mode == "poll":
        try:
            qs = json.loads(task.poll_questions_json or "[]")
        except json.JSONDecodeError:
            qs = []
        if not qs:
            issues.append("Для мини-опроса необходимо добавить хотя бы один вопрос.")
    elif task.verification_mode == "code":
        try:
            codes = json.loads(task.offline_codes_json or "[]")
        except json.JSONDecodeError:
            codes = []
        if not codes:
            issues.append("Для офлайн-подтверждения необходимо задать одноразовые коды.")

    trace.append(
        {
            "step": 1,
            "tool": "check_required_fields",
            "status": "ok" if not issues else "warn",
            "detail": (
                f"Поля, критерии ({len(criteria) or 1}), формат места ({task.location_type}) и {task.points} б. корректны."
                if not issues
                else "; ".join(issues)
            ),
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        }
    )

    # Step 2: check duplicate tasks in DB
    t1 = time.perf_counter()
    existing_tasks = db.query(Task).filter(Task.id != task.id).all()
    cur_tokens = _tokenize(f"{task.title} {task.description}")
    dup_title = None
    best_sim = 0.0
    for other in existing_tasks:
        sim = _jaccard(cur_tokens, _tokenize(f"{other.title} {other.description}"))
        if sim > best_sim:
            best_sim = sim
            dup_title = other.title
    if best_sim >= 0.65:
        issues.append(f"Обнаружено очень похожее задание: «{dup_title}» (сходство {int(best_sim * 100)}%).")
    trace.append(
        {
            "step": 2,
            "tool": "check_duplicate_tasks",
            "status": "warn" if best_sim >= 0.65 else "ok",
            "detail": (
                f"Найдено пересечение ({int(best_sim * 100)}%) с «{dup_title}»."
                if best_sim >= 0.65
                else "Дубликатов среди существующих заданий не обнаружено."
            ),
            "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
        }
    )

    # Step 3: policy & clarity audit (GigaChat with deterministic fallback)
    t2 = time.perf_counter()
    combined = f"{task.title} {task.description} {task.conditions} {task.steps_instructions}".lower()
    found_spam = [kw for kw in SPAM_KEYWORDS if kw in combined]
    if found_spam:
        issues.append(f"Обнаружены недопустимые слова или запрос ПДн: {', '.join(found_spam)}.")

    llm_data = _call_gigachat_json(
        system_prompt=(
            "Ты ИИ-модератор городского портала «Моя Казань». Оцени заявку на городское задание "
            "(без персональных данных). Верни строго JSON: "
            '{"verdict":"approve"|"needs_fix","confidence":0.0-1.0,"summary":"кратко до 140 символов","suggested_comment":"комментарий модератору"}.'
        ),
        user_prompt=(
            f"Название: {task.title}\nОписание: {task.description}\n"
            f"Порядок выполнения: {task.steps_instructions}\n"
            f"Критерии проверки: {criteria or task.conditions}\nБаллы: {task.points}\n"
            f"Способ проверки: {task.verification_mode}\nНайденные системные замечания: {issues}"
        ),
    )

    if llm_data and llm_data.get("verdict") in ("approve", "needs_fix"):
        source = "gigachat"
        verdict = "needs_fix" if issues else llm_data["verdict"]
        confidence = float(llm_data.get("confidence", 0.88))
        summary = str(llm_data.get("summary", "Проверено GigaChat."))
        suggested_comment = str(llm_data.get("suggested_comment", ""))
    else:
        source = "local_fallback"
        verdict = "needs_fix" if issues else "approve"
        confidence = 0.91 if not issues else 0.86
        if issues:
            summary = "Требуется доработка заявки перед публикацией."
            suggested_comment = "Пожалуйста, исправьте замечания: " + " ".join(issues)
        else:
            summary = "Заявка соответствует регламенту «Моя Казань», критерии проверки понятны."
            suggested_comment = "Можно согласовать к публикации."

    trace.append(
        {
            "step": 3,
            "tool": "policy_and_clarity_audit",
            "status": "ok" if verdict == "approve" else "warn",
            "detail": f"[{source}] {summary} (уверенность {int(confidence * 100)}%).",
            "duration_ms": round((time.perf_counter() - t2) * 1000, 1),
        }
    )

    risk_level = "high" if found_spam else ("medium" if issues else "low")
    return {
        "verdict": verdict,
        "confidence": round(confidence, 2),
        "risk_level": risk_level,
        "summary": summary,
        "issues": issues,
        "suggested_comment": suggested_comment,
        "source": source,
        "trace": trace,
    }


def run_submission_verification(
    db: Session,
    task: Task,
    resident_id: int,
    report_text: str,
    photo_path: str | None,
    photo_hash: str | None,
    poll_answers: dict[str, str] | None,
    submitted_code: str | None,
) -> dict[str, Any]:
    trace: list[dict[str, Any]] = []

    # Step 1: check idempotency for one-time tasks
    t0 = time.perf_counter()
    already_awarded = False
    if task.is_one_time:
        existing_tx = (
            db.query(PointTransaction)
            .filter(
                PointTransaction.user_id == resident_id,
                PointTransaction.task_id == task.id,
                PointTransaction.delta > 0,
            )
            .first()
        )
        already_awarded = existing_tx is not None

    trace.append(
        {
            "step": 1,
            "tool": "check_idempotency",
            "status": "warn" if already_awarded else "ok",
            "detail": (
                "Баллы по этому одноразовому заданию уже начислялись ранее — двойное начисление заблокировано."
                if already_awarded
                else "Повторных начислений по данному заданию нет."
            ),
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
        }
    )

    # Step 2: verification mode specific automation
    t1 = time.perf_counter()
    if task.verification_mode == "poll":
        questions = json.loads(task.poll_questions_json or "[]")
        answers = poll_answers or {}
        missing = [q["id"] for q in questions if not str(answers.get(q["id"], "")).strip()]
        if missing:
            trace.append(
                {
                    "step": 2,
                    "tool": "verify_embedded_poll",
                    "status": "fail",
                    "detail": f"Не заполнены обязательные вопросы опроса ({len(missing)} из {len(questions)}). Переход без ответов не засчитывается.",
                    "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
                }
            )
            return {
                "status": "needs_revision",
                "ai_verdict": "incomplete_poll",
                "ai_confidence": 1.0,
                "ai_summary": "Мини-опрос заполнен не полностью — ответьте на все вопросы.",
                "reviewer_comment": "Ответьте на все вопросы встроенного мини-опроса и отправьте повторно.",
                "auto_processed": True,
                "duplicate_flag": False,
                "already_awarded": already_awarded,
                "trace": trace,
            }

        trace.append(
            {
                "step": 2,
                "tool": "verify_embedded_poll",
                "status": "ok",
                "detail": f"Все {len(questions)} вопросов встроенного мини-опроса заполнены корректно.",
                "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
            }
        )
        comment = (
            "Мини-опрос пройден повторно: баллы по одноразовому заданию уже начислялись ранее."
            if already_awarded
            else "Мини-опрос подтверждён автоматически — баллы начислены без ручной проверки."
        )
        return {
            "status": "approved",
            "ai_verdict": "auto_approved_poll",
            "ai_confidence": 1.0,
            "ai_summary": comment,
            "reviewer_comment": comment,
            "auto_processed": True,
            "duplicate_flag": False,
            "already_awarded": already_awarded,
            "trace": trace,
        }

    if task.verification_mode == "code":
        clean_code = (submitted_code or "").strip().upper()
        codes = json.loads(task.offline_codes_json or "[]")
        matched = next((item for item in codes if str(item.get("code", "")).upper() == clean_code), None)
        if not clean_code or not matched:
            trace.append(
                {
                    "step": 2,
                    "tool": "verify_offline_code",
                    "status": "fail",
                    "detail": "Введённый одноразовый код не найден в реестре мероприятия.",
                    "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
                }
            )
            return {
                "status": "rejected",
                "ai_verdict": "invalid_code",
                "ai_confidence": 1.0,
                "ai_summary": "Одноразовый код недействителен.",
                "reviewer_comment": "Код не найден. Проверьте код, выданный координатором на площадке.",
                "auto_processed": True,
                "duplicate_flag": False,
                "already_awarded": already_awarded,
                "trace": trace,
            }
        if matched.get("used_by") is not None:
            trace.append(
                {
                    "step": 2,
                    "tool": "verify_offline_code",
                    "status": "fail",
                    "detail": f"Код {clean_code} уже был погашен ранее.",
                    "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
                }
            )
            return {
                "status": "rejected",
                "ai_verdict": "code_already_used",
                "ai_confidence": 1.0,
                "ai_summary": "Попытка повторного использования одноразового кода заблокирована.",
                "reviewer_comment": f"Одноразовый код {clean_code} уже использован.",
                "auto_processed": True,
                "duplicate_flag": True,
                "already_awarded": already_awarded,
                "trace": trace,
            }

        matched["used_by"] = resident_id
        task.offline_codes_json = json.dumps(codes, ensure_ascii=False)
        trace.append(
            {
                "step": 2,
                "tool": "verify_offline_code",
                "status": "ok",
                "detail": f"Одноразовый код {clean_code} валиден и погашен автоматически.",
                "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
            }
        )
        comment = (
            "Код принят, но баллы по этому одноразовому заданию уже начислялись ранее."
            if already_awarded
            else f"Участие подтверждено одноразовым кодом {clean_code} автоматически."
        )
        return {
            "status": "approved",
            "ai_verdict": "auto_approved_code",
            "ai_confidence": 1.0,
            "ai_summary": comment,
            "reviewer_comment": comment,
            "auto_processed": True,
            "duplicate_flag": False,
            "already_awarded": already_awarded,
            "trace": trace,
        }

    # Manual or AI-assisted text/photo report
    cleaned_text = (report_text or "").strip()
    completeness_issues: list[str] = []
    if len(cleaned_text) < MIN_REPORT_LENGTH or cleaned_text.lower() in LOW_EFFORT_PATTERNS:
        completeness_issues.append(
            f"Слишком короткий или формальный отчёт (нужно минимум {MIN_REPORT_LENGTH} осмысленных символов)."
        )
    if task.requires_photo and not photo_path:
        completeness_issues.append("Для этого задания требуется прикрепить фотографию.")

    if completeness_issues:
        trace.append(
            {
                "step": 2,
                "tool": "check_report_completeness",
                "status": "fail",
                "detail": " ".join(completeness_issues),
                "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
            }
        )
        reason = "Автопроверка вернула отчёт на доработку: " + " ".join(completeness_issues)
        return {
            "status": "needs_revision",
            "ai_verdict": "incomplete_report",
            "ai_confidence": 0.96,
            "ai_summary": "Отчёт неполный — автоматически возвращён жителю без нагрузки на организатора.",
            "reviewer_comment": reason,
            "auto_processed": True,
            "duplicate_flag": False,
            "already_awarded": already_awarded,
            "trace": trace,
        }

    trace.append(
        {
            "step": 2,
            "tool": "check_report_completeness",
            "status": "ok",
            "detail": f"Отчёт содержит {len(cleaned_text)} симв." + (" и фото." if photo_path else "."),
            "duration_ms": round((time.perf_counter() - t1) * 1000, 1),
        }
    )

    # Step 3: anti-fraud duplicate detection (SHA-256 photo hash & identical report text)
    # Exclude resident's own previous report on the same task that was returned for revision (needs_revision)
    t2 = time.perf_counter()
    dup_reason = None
    if photo_hash:
        dup_photo = (
            db.query(Submission)
            .filter(
                Submission.photo_hash == photo_hash,
                ~and_(
                    Submission.resident_id == resident_id,
                    Submission.task_id == task.id,
                    Submission.status == "needs_revision",
                ),
            )
            .first()
        )
        if dup_photo:
            dup_reason = f"Фотография полностью совпадает (SHA-256) с ранее отправленным отчётом #{dup_photo.id}."
    if not dup_reason and len(cleaned_text) >= 25:
        norm_text = re.sub(r"\s+", " ", cleaned_text.lower())
        prev_subs = db.query(Submission).filter(Submission.task_id == task.id).all()
        for prev in prev_subs:
            if prev.resident_id == resident_id and prev.status == "needs_revision":
                continue
            prev_norm = re.sub(r"\s+", " ", (prev.report_text or "").strip().lower())
            if prev_norm == norm_text:
                dup_reason = f"Текст отчёта полностью дублирует ранее отправленный отчёт #{prev.id}."
                break

    if dup_reason:
        trace.append(
            {
                "step": 3,
                "tool": "check_antifraud_duplicates",
                "status": "fail",
                "detail": dup_reason,
                "duration_ms": round((time.perf_counter() - t2) * 1000, 1),
            }
        )
        return {
            "status": "pending_organizer",
            "ai_verdict": "duplicate_detected",
            "ai_confidence": 0.25,
            "ai_summary": f"Подозрение на повтор/дубль: {dup_reason} Проверьте отчёт или передайте модератору как спорный случай.",
            "reviewer_comment": None,
            "auto_processed": False,
            "duplicate_flag": True,
            "already_awarded": already_awarded,
            "trace": trace,
        }

    trace.append(
        {
            "step": 3,
            "tool": "check_antifraud_duplicates",
            "status": "ok",
            "detail": "Дублей фотографий (SHA-256) и повторов текста не выявлено.",
            "duration_ms": round((time.perf_counter() - t2) * 1000, 1),
        }
    )

    # Step 4: semantic relevance check via GigaChat or deterministic fallback
    t3 = time.perf_counter()
    llm_data = _call_gigachat_json(
        system_prompt=(
            "Ты ИИ-агент верификации отчётов жителей на городском портале «Моя Казань». "
            "Сопоставь отчёт с условиями задания (персональных данных нет). Верни строго JSON: "
            '{"verdict":"approve"|"needs_human"|"needs_revision","confidence":0.0-1.0,"reasoning":"краткое объяснение до 150 символов"}.'
        ),
        user_prompt=(
            f"Задание: {task.title}\nУсловия и критерии: {task.conditions}\n"
            f"Отчёт жителя: {cleaned_text}\nПрикреплено фото: {'да' if photo_path else 'нет'}"
        ),
    )

    if llm_data and llm_data.get("verdict") in ("approve", "needs_human", "needs_revision"):
        source = "gigachat"
        verdict = llm_data["verdict"]
        confidence = float(llm_data.get("confidence", 0.8))
        reasoning = str(llm_data.get("reasoning", "Оценено GigaChat."))
    else:
        source = "local_fallback"
        task_tokens = _tokenize(f"{task.title} {task.description} {task.conditions}")
        report_tokens = _tokenize(cleaned_text)
        overlap = len(task_tokens & report_tokens)
        has_details = len(cleaned_text) >= 40 and len(report_tokens) >= 6
        if has_details and (overlap >= 1 or photo_path):
            verdict = "approve"
            confidence = 0.89 if photo_path else 0.86
            reasoning = "Отчёт подробный и соответствует критериям задания."
        elif len(cleaned_text) >= 25:
            verdict = "needs_human"
            confidence = 0.68
            reasoning = "Отчёт формально заполнен, но требует подтверждения сотрудника."
        else:
            verdict = "needs_human"
            confidence = 0.52
            reasoning = "Недостаточно контекста для уверенного авторешения — передано на ручную проверку."

    trace.append(
        {
            "step": 4,
            "tool": "semantic_relevance_eval",
            "status": "ok" if verdict == "approve" else "warn",
            "detail": f"[{source}] {reasoning} (уверенность {int(confidence * 100)}%).",
            "duration_ms": round((time.perf_counter() - t3) * 1000, 1),
        }
    )

    # Step 5: routing decision — all human-review reports go to the task organizer first
    if task.verification_mode == "ai_assist":
        if verdict == "approve" and confidence >= 0.85:
            final_status = "approved"
            auto_processed = True
            comment = (
                "Отчёт подтверждён ИИ-агентом, но баллы по одноразовому заданию уже начислялись ранее."
                if already_awarded
                else f"Автоподтверждено ИИ-агентом ({int(confidence * 100)}%): {reasoning}"
            )
        elif verdict == "needs_revision":
            final_status = "needs_revision"
            auto_processed = True
            comment = f"Возвращено на доработку ИИ-агентом: {reasoning}"
        else:
            final_status = "pending_organizer"
            auto_processed = False
            comment = None
    else:
        final_status = "pending_organizer"
        auto_processed = False
        comment = None

    trace.append(
        {
            "step": 5,
            "tool": "routing_decision",
            "status": "ok",
            "detail": f"Итоговый маршрут: {final_status}" + (" (без ручного участия)" if auto_processed else " (передано человеку)"),
            "duration_ms": 0.2,
        }
    )

    return {
        "status": final_status,
        "ai_verdict": verdict,
        "ai_confidence": round(confidence, 2),
        "ai_summary": reasoning,
        "reviewer_comment": comment,
        "auto_processed": auto_processed,
        "duplicate_flag": False,
        "already_awarded": already_awarded,
        "trace": trace,
    }
