import { useEffect, useState } from "react";
import { Plus, Trash2, Clock, Sparkles, CheckCircle2 } from "lucide-react";
import { ApiError, api } from "../../api/client";
import type { LocationType, ScheduleMode, Task, VerificationMode } from "../../types";
import {
  buildKazanIso,
  isValidCalendarDate,
  isValidTime,
  splitIsoToDateAndTime,
  TEXT_REPORT_VERIFICATION_LABEL,
} from "../../utils/taskFormat";
import {
  MIN_CRITERION_LENGTH,
  MIN_OFFLINE_CODE_LENGTH,
  MIN_POLL_QUESTION_LENGTH,
  MIN_TASK_DESCRIPTION_LENGTH,
  MIN_TASK_STEPS_LENGTH,
  MIN_TASK_TITLE_LENGTH,
  findProhibitedContent,
} from "../../utils/validation";
import { FieldHelpTooltip } from "./FieldHelpTooltip";
import { AddressAutocomplete } from "./AddressAutocomplete";

interface Props {
  organizerId: number;
  editingTask: Task | null;
  onCancelEdit: () => void;
  onSaved: (task: Task) => void;
  onGoToMyTasks: () => void;
}

const MAX_LOCATION_POINTS = 10;

const KAZAN_CRITERIA_EXAMPLES = [
  "Указана станция метро Казани",
  "Описан результат прохода через турникет",
  "Приложено фото, если оно обязательно",
  "Отчёт возвращается при формальной отписке или отсутствии фактов",
];

function getKazanDate(daysAhead = 0): string {
  const kazanTime = Date.now() + (3 + daysAhead * 24) * 60 * 60 * 1000;
  return new Date(kazanTime).toISOString().slice(0, 10);
}

function getDefaultFutureDate(): string {
  return getKazanDate(7);
}

export function TaskFormTab({ organizerId, editingTask, onCancelEdit, onSaved, onGoToMyTasks }: Props) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("subbotnik");

  const [locationType, setLocationType] = useState<LocationType>("address");
  const [addressRaw, setAddressRaw] = useState("");
  const [addressNormalized, setAddressNormalized] = useState<string | null>(null);
  const [addressSource, setAddressSource] = useState<"demo_directory" | "external" | null>(null);
  const [locationZone, setLocationZone] = useState("");
  const [locationAddresses, setLocationAddresses] = useState<string[]>([]);
  const [locationSearch, setLocationSearch] = useState("");

  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>("flexible");
  const [startDate, setStartDate] = useState(getDefaultFutureDate());
  const [startTime, setStartTime] = useState("10:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");

  const [deadlineDate, setDeadlineDate] = useState(getDefaultFutureDate());
  const [deadlineTime, setDeadlineTime] = useState("20:00");
  const [durationStr, setDurationStr] = useState("");
  const [maxParticipantsStr, setMaxParticipantsStr] = useState("");

  const [stepsInstructions, setStepsInstructions] = useState("");
  const [trainingMaterial, setTrainingMaterial] = useState("");
  const [criteria, setCriteria] = useState<string[]>([""]);

  const [verificationMode, setVerificationMode] = useState<VerificationMode>("manual");
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [photoNote, setPhotoNote] = useState("");
  const [isOneTime, setIsOneTime] = useState(true);
  const [pointsStr, setPointsStr] = useState("25");
  const [codesInput, setCodesInput] = useState("KZN-EVENT-201, KZN-EVENT-202");
  const [pollQuestion, setPollQuestion] = useState("Оцените актуальность городской инициативы");
  const [pollOptions, setPollOptions] = useState("Очень актуально, Полезно, Требует доработки");

  const [participantNote, setParticipantNote] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submittedTask, setSubmittedTask] = useState<Task | null>(null);

  useEffect(() => {
    setSubmittedTask(null);
    setErrors({});
    setServerError(null);
    setLocationSearch("");

    if (!editingTask) {
      setTitle("");
      setDescription("");
      setCategory("subbotnik");
      setLocationType("address");
      setAddressRaw("");
      setAddressNormalized(null);
      setAddressSource(null);
      setLocationZone("");
      setLocationAddresses([]);
      setScheduleMode("flexible");
      const defDate = getDefaultFutureDate();
      setStartDate(defDate);
      setStartTime("10:00");
      setEndDate("");
      setEndTime("");
      setDeadlineDate(defDate);
      setDeadlineTime("20:00");
      setDurationStr("");
      setMaxParticipantsStr("");
      setStepsInstructions("");
      setTrainingMaterial("");
      setCriteria([""]);
      setVerificationMode("manual");
      setRequiresPhoto(false);
      setPhotoNote("");
      setIsOneTime(true);
      setPointsStr("25");
      setParticipantNote("");
      return;
    }

    setTitle(editingTask.title);
    setDescription(editingTask.description);
    setCategory(editingTask.category);
    setLocationType(editingTask.location_type);
    setAddressRaw(editingTask.address_normalized || editingTask.address_raw || "");
    setAddressNormalized(editingTask.address_normalized);
    setAddressSource(editingTask.address_verified_source);
    setLocationZone(editingTask.location_zone || "");
    setLocationAddresses(
      editingTask.location_type === "multi"
        ? editingTask.coordinates.map(({ label }) => label).filter(Boolean)
        : [],
    );
    setScheduleMode(editingTask.schedule_mode);

    const startSplit = splitIsoToDateAndTime(editingTask.event_start_at);
    setStartDate(startSplit.date || getDefaultFutureDate());
    setStartTime(startSplit.time || "10:00");

    const endSplit = splitIsoToDateAndTime(editingTask.event_end_at);
    setEndDate(endSplit.date);
    setEndTime(endSplit.time);

    const dlSplit = splitIsoToDateAndTime(editingTask.report_deadline_at);
    setDeadlineDate(dlSplit.date || editingTask.deadline);
    setDeadlineTime(dlSplit.time || "20:00");

    setDurationStr(editingTask.duration_minutes ? String(editingTask.duration_minutes) : "");
    setMaxParticipantsStr(editingTask.max_participants ? String(editingTask.max_participants) : "");

    setStepsInstructions(editingTask.steps_instructions || "");
    setTrainingMaterial(editingTask.training_material || "");
    setCriteria(editingTask.criteria.length > 0 ? [...editingTask.criteria] : [""]);

    setVerificationMode(editingTask.verification_mode);
    setRequiresPhoto(editingTask.requires_photo);
    setPhotoNote(editingTask.photo_requirement_note || "");
    setIsOneTime(editingTask.is_one_time);
    setPointsStr(String(editingTask.points));
    if (editingTask.offline_codes.length > 0) {
      setCodesInput(editingTask.offline_codes.map((c) => c.code).join(", "));
    }
    setParticipantNote(editingTask.participant_note || "");
  }, [editingTask]);

  const photoSupported = verificationMode === "manual";

  const handleModeChange = (nextMode: VerificationMode) => {
    setVerificationMode(nextMode);
    if (nextMode !== "manual") {
      setRequiresPhoto(false);
      setPhotoNote("");
    }
  };

  const updateCriterion = (index: number, value: string) => {
    setCriteria((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const addCriterion = (preset?: string) => {
    setCriteria((prev) => {
      if (preset && prev.length === 1 && !prev[0].trim()) {
        return [preset];
      }
      return [...prev, preset ?? ""];
    });
  };

  const removeCriterion = (index: number) => {
    setCriteria((prev) => (prev.length <= 1 ? [""] : prev.filter((_, idx) => idx !== index)));
  };

  const validateClient = (): Record<string, string> => {
    const next: Record<string, string> = {};

    const cleanTitle = title.trim();
    if (cleanTitle.length < MIN_TASK_TITLE_LENGTH) {
      next.title = `Название задания должно содержать минимум ${MIN_TASK_TITLE_LENGTH} символов.`;
    } else {
      const badTitle = findProhibitedContent(cleanTitle);
      if (badTitle) next.title = badTitle;
    }

    const cleanDescription = description.trim();
    if (cleanDescription.length < MIN_TASK_DESCRIPTION_LENGTH) {
      next.description = `Описание и цель задания должны содержать минимум ${MIN_TASK_DESCRIPTION_LENGTH} символов.`;
    } else {
      const badDesc = findProhibitedContent(cleanDescription);
      if (badDesc) next.description = badDesc;
    }

    if (locationType === "address") {
      if (!addressRaw.trim()) {
        next.address = "Укажите адрес проведения и выберите вариант из подсказок.";
      } else if (!addressNormalized) {
        next.address = "Адрес не найден — выберите подтверждённый вариант из списка подсказок.";
      }
    } else if (locationType === "multi") {
      if (!locationZone.trim() && locationAddresses.length === 0) {
        next.locationZone = "Опишите зону выполнения или добавьте места из справочника.";
      } else {
        const badZone = findProhibitedContent(locationZone);
        if (badZone) next.locationZone = badZone;
      }
      if (locationSearch.trim()) {
        next.locationAddresses = "Выберите место из подсказок или очистите строку поиска.";
      }
    }

    // Deadline validation
    if (!isValidCalendarDate(deadlineDate) || !isValidTime(deadlineTime)) {
      next.deadline = "Укажите реальную календарную дату и корректное время (ЧЧ:ММ, Казань UTC+3).";
    } else {
      const deadlineIso = buildKazanIso(deadlineDate, deadlineTime);
      const deadlineMs = Date.parse(deadlineIso);
      if (deadlineMs <= Date.now()) {
        next.deadline = "Срок выполнения и отправки отчёта должен быть в будущем (Казань, UTC+3).";
      }

      if (scheduleMode === "fixed") {
        if (!isValidCalendarDate(startDate) || !isValidTime(startTime)) {
          next.schedule = "Укажите реальную дату и время начала проведения.";
        } else {
          const startIso = buildKazanIso(startDate, startTime);
          const startMs = Date.parse(startIso);
          if (deadlineMs < startMs) {
            next.deadline = "Срок отправки отчёта не может быть раньше начала проведения задания.";
          }
          if (endDate || endTime) {
            const effEndDate = endDate || startDate;
            if (!isValidCalendarDate(effEndDate) || !isValidTime(endTime)) {
              next.schedule = "Укажите корректную дату и время окончания проведения.";
            } else {
              const endMs = Date.parse(buildKazanIso(effEndDate, endTime));
              if (endMs <= startMs) {
                next.schedule = "Время окончания проведения должно быть позже времени начала.";
              } else if (deadlineMs < endMs && !next.deadline) {
                next.deadline = "Срок отправки отчёта не может быть раньше окончания проведения задания.";
              }
            }
          }
        }
      }
    }

    if (durationStr.trim() !== "") {
      if (!/^\d+$/.test(durationStr.trim()) || Number(durationStr.trim()) < 1) {
        next.duration = "Укажите положительное целое число минут.";
      }
    }

    if (maxParticipantsStr.trim() !== "") {
      if (!/^\d+$/.test(maxParticipantsStr.trim()) || Number(maxParticipantsStr.trim()) < 1) {
        next.maxParticipants = "Укажите положительное целое число участников.";
      }
    }

    const cleanSteps = stepsInstructions.trim();
    if (cleanSteps.length < MIN_TASK_STEPS_LENGTH) {
      next.stepsInstructions = `Опишите порядок действий подробнее (минимум ${MIN_TASK_STEPS_LENGTH} символов).`;
    } else {
      const badSteps = findProhibitedContent(cleanSteps);
      if (badSteps) next.stepsInstructions = badSteps;
    }

    const badTraining = findProhibitedContent(trainingMaterial);
    if (badTraining) next.trainingMaterial = badTraining;

    const cleanCriteria = criteria.map((c) => c.trim()).filter(Boolean);
    if (cleanCriteria.length === 0) {
      next.criteria = "Добавьте хотя бы один критерий проверки отчёта.";
    } else if (cleanCriteria.some((c) => c.length < MIN_CRITERION_LENGTH)) {
      next.criteria = `Каждый критерий проверки должен содержать минимум ${MIN_CRITERION_LENGTH} символов.`;
    } else {
      const badCriterion = cleanCriteria.map((c) => findProhibitedContent(c)).find(Boolean);
      if (badCriterion) next.criteria = badCriterion;
    }

    if (photoSupported && requiresPhoto) {
      const badPhotoNote = findProhibitedContent(photoNote);
      if (badPhotoNote) next.photoNote = badPhotoNote;
    }

    const badParticipantNote = findProhibitedContent(participantNote);
    if (badParticipantNote) next.participantNote = badParticipantNote;

    if (!/^\d+$/.test(pointsStr.trim())) {
      next.points = "Баллы должны быть целым числом от 1 до 10 000.";
    } else {
      const pts = Number(pointsStr.trim());
      if (pts < 1 || pts > 10000) {
        next.points = "Баллы должны быть в диапазоне от 1 до 10 000.";
      }
    }

    if (verificationMode === "poll") {
      const cleanQuestion = pollQuestion.trim();
      const opts = pollOptions.split(",").map((s) => s.trim()).filter(Boolean);
      const uniqueOpts = new Set(opts.map((o) => o.toLowerCase()));
      if (cleanQuestion.length < MIN_POLL_QUESTION_LENGTH) {
        next.verificationMode = `Текст вопроса мини-опроса должен содержать минимум ${MIN_POLL_QUESTION_LENGTH} символа.`;
      } else if (uniqueOpts.size < 2) {
        next.verificationMode = "Укажите минимум 2 разных варианта ответа через запятую.";
      } else {
        const badPoll = findProhibitedContent(`${cleanQuestion} ${opts.join(" ")}`);
        if (badPoll) next.verificationMode = badPoll;
      }
    }

    if (verificationMode === "code") {
      const codes = codesInput.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
      if (codes.length === 0) {
        next.verificationMode = "Добавьте хотя бы один одноразовый код.";
      } else if (codes.some((c) => c.length < MIN_OFFLINE_CODE_LENGTH)) {
        next.verificationMode = `Каждый одноразовый код должен содержать минимум ${MIN_OFFLINE_CODE_LENGTH} символа.`;
      } else if (new Set(codes).size !== codes.length) {
        next.verificationMode = "Одноразовые коды в одном задании не должны повторяться.";
      }
    }

    return next;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const clientErrors = validateClient();
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;

    const cleanCriteria = criteria.map((c) => c.trim()).filter(Boolean);
    const effEndDate = endDate || startDate;
    const payload = {
      organizer_id: organizerId,
      title: title.trim(),
      description: description.trim(),
      category,
      location_type: locationType,
      address_raw: locationType === "address" ? addressRaw.trim() : null,
      address_normalized: locationType === "address" ? addressNormalized : null,
      location_zone: locationType === "multi" ? locationZone.trim() : null,
      location_addresses: locationType === "multi" ? locationAddresses : undefined,
      schedule_mode: scheduleMode,
      event_start_at: scheduleMode === "fixed" ? buildKazanIso(startDate, startTime) : null,
      event_end_at: scheduleMode === "fixed" && endTime ? buildKazanIso(effEndDate, endTime) : null,
      report_deadline_at: buildKazanIso(deadlineDate, deadlineTime),
      duration_minutes: durationStr.trim() ? Number(durationStr.trim()) : null,
      max_participants: maxParticipantsStr.trim() ? Number(maxParticipantsStr.trim()) : null,
      steps_instructions: stepsInstructions.trim(),
      training_material: trainingMaterial.trim() || null,
      conditions: cleanCriteria.join("; "),
      criteria: cleanCriteria,
      points: Number(pointsStr.trim()),
      is_one_time: isOneTime,
      requires_photo: photoSupported ? requiresPhoto : false,
      photo_requirement_note: photoSupported && requiresPhoto ? photoNote.trim() || null : null,
      verification_mode: verificationMode,
      poll_questions:
        verificationMode === "poll"
          ? [
              {
                id: "q1",
                question: pollQuestion.trim() || "Оцените актуальность инициативы",
                options: pollOptions
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              },
            ]
          : undefined,
      offline_codes:
        verificationMode === "code"
          ? codesInput
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      participant_note: participantNote.trim() || null,
    };

    setSaving(true);
    try {
      const saved = editingTask
        ? await api.updateTask(editingTask.id, payload)
        : await api.createTask(payload);
      setSubmittedTask(saved);
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 503 || err.message.includes("Адрес не найден"))) {
        const field = locationType === "multi" ? "locationAddresses" : "address";
        setErrors((prev) => ({ ...prev, [field]: err.message }));
      } else {
        setServerError(err instanceof Error ? err.message : "Не удалось сохранить задание");
      }
    } finally {
      setSaving(false);
    }
  };

  if (submittedTask) {
    const published = submittedTask.status === "approved";
    const statusColor = published ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900";
    const StatusIcon = published ? CheckCircle2 : Clock;
    return (
      <div className="kzn-card mx-auto max-w-2xl p-6 text-center space-y-4">
        <div className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${statusColor}`}>
          <StatusIcon aria-hidden="true" className="h-6 w-6" />
        </div>
        <div>
          <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${statusColor}`}>
            {published ? "Опубликовано автоматически" : "На модерации"}
          </span>
          <h2 className="mt-3 text-lg font-bold text-slate-900">
            Задание «{submittedTask.title}» {published ? "опубликовано" : "отправлено"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {published
              ? "Заявка прошла проверку ИИ, и задание уже доступно жителям."
              : "Заявка появилась в очереди модератора. Жители увидят задание после согласования."}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button type="button" onClick={onGoToMyTasks} className="kzn-btn-primary px-5 py-2.5 text-sm">
            Перейти в «Мои задания»
          </button>
          <button
            type="button"
            onClick={() => {
              setSubmittedTask(null);
              onCancelEdit();
            }}
            className="kzn-btn-secondary px-5 py-2.5 text-sm"
          >
            Создать ещё одно задание
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mx-auto max-w-3xl space-y-6">
      {editingTask && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div>
            <span className="font-bold">Редактирование задания #{editingTask.id}.</span>{" "}
            <span>После сохранения заявка будет отправлена на повторную модерацию. </span>
            {editingTask.moderation_comment && (
              <span>Замечание модератора: «{editingTask.moderation_comment}»</span>
            )}
          </div>
          <button
            type="button"
            onClick={onCancelEdit}
            className="text-xs font-semibold text-amber-800 underline hover:text-amber-950"
          >
            Отменить редактирование
          </button>
        </div>
      )}

      {serverError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {serverError}
        </div>
      )}

      {/* РАЗДЕЛ 1: О задании */}
      <section className="kzn-card p-5 space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-base font-bold text-[var(--kzn-navy)]">1. О задании</h2>
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Название задания *</span>
            <FieldHelpTooltip
              label="Название задания"
              text="Коротко опишите действие. Например, «Протестируйте новые турникеты в метро»."
            />
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например: Протестируйте новые турникеты в метро"
            className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none ${
              errors.title ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.title && <p className="mt-1 text-xs font-medium text-red-600">{errors.title}</p>}
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Описание и цель *</span>
            <FieldHelpTooltip
              label="Описание и цель"
              text="Расскажите, зачем нужно задание и какую пользу принесёт участие."
            />
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Зачем городу это задание и на что повлияют результаты участников"
            className={`w-full rounded-xl border p-3 text-sm focus:outline-none ${
              errors.description ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.description && <p className="mt-1 text-xs font-medium text-red-600">{errors.description}</p>}
        </div>
      </section>

      {/* РАЗДЕЛ 2: Место и время */}
      <section className="kzn-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <h2 className="text-base font-bold text-[var(--kzn-navy)]">2. Место и время</h2>
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-[var(--kzn-blue)]">
            Часовой пояс: Казань (MSK, UTC+3)
          </span>
        </div>

        <div>
          <label className="mb-1.5 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Где выполнить задание *</span>
            <FieldHelpTooltip
              label="Где выполнить задание"
              text="Выберите один вариант: «По конкретному адресу», «В нескольких местах» или «Онлайн»."
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                { value: "address", label: "По конкретному адресу" },
                { value: "multi", label: "В нескольких местах" },
                { value: "online", label: "Онлайн" },
              ] as { value: LocationType; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setLocationType(opt.value);
                  setErrors((prev) => {
                    const copy = { ...prev };
                    delete copy.address;
                    delete copy.locationZone;
                    delete copy.locationAddresses;
                    return copy;
                  });
                }}
                className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${
                  locationType === opt.value
                    ? "border-[var(--kzn-blue)] bg-[var(--kzn-blue-soft)] text-[var(--kzn-blue)]"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {locationType === "address" && (
          <div>
            <label htmlFor="task-address" className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
              <span>Адрес проведения *</span>
              <FieldHelpTooltip
                label="Адрес проведения"
                text="Начните вводить адрес и выберите подходящий вариант из подсказок."
              />
            </label>
            <AddressAutocomplete
              inputId="task-address"
              value={addressRaw}
              normalizedAddress={addressNormalized}
              verifiedSource={addressSource}
              error={errors.address}
              onChange={(next) => {
                setAddressRaw(next.raw);
                setAddressNormalized(next.normalized);
                setAddressSource(next.source);
                setErrors((prev) => {
                  const copy = { ...prev };
                  delete copy.address;
                  return copy;
                });
              }}
            />
          </div>
        )}

        {locationType === "multi" && (
          <div>
            <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
              <span>Где можно выполнить задание</span>
              <FieldHelpTooltip
                label="Где можно выполнить задание"
                text="Опишите зону или добавьте конкретные места из справочника. На карте появятся метки выбранных мест."
              />
            </label>
            <textarea
              rows={2}
              value={locationZone}
              onChange={(e) => setLocationZone(e.target.value)}
              placeholder="Например: На любой станции метро Казани, где установлены турникеты нового поколения"
              className={`w-full rounded-xl border p-3 text-sm focus:outline-none ${
                errors.locationZone ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
              }`}
            />
            {errors.locationZone && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.locationZone}</p>
            )}
            <div className="mt-3 space-y-2">
              <label htmlFor="task-location-search" className="block text-sm font-semibold text-slate-800">
                Места на карте
              </label>
              {locationAddresses.length < MAX_LOCATION_POINTS && (
                <AddressAutocomplete
                  inputId="task-location-search"
                  value={locationSearch}
                  normalizedAddress={null}
                  verifiedSource={null}
                  error={errors.locationAddresses}
                  onChange={({ raw, normalized }) => {
                    if (normalized) {
                      setLocationAddresses((previous) =>
                        previous.includes(normalized) ? previous : [...previous, normalized]
                      );
                    }
                    setLocationSearch(normalized ? "" : raw);
                    setErrors(({ locationAddresses: _locations, locationZone: _zone, ...rest }) => rest);
                  }}
                />
              )}
              {locationAddresses.length > 0 && (
                <ul className="space-y-1">
                  {locationAddresses.map((address) => (
                    <li key={address} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
                      <span>{address}</span>
                      <button
                        type="button"
                        aria-label={`Удалить место: ${address}`}
                        onClick={() => setLocationAddresses((previous) => previous.filter((item) => item !== address))}
                        className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {locationAddresses.length >= MAX_LOCATION_POINTS && (
                <p className="text-xs text-slate-600">{errors.locationAddresses || "Добавлено 10 мест — максимальное количество."}</p>
              )}
            </div>
          </div>
        )}

        {/* Время проведения */}
        <div className="space-y-3 rounded-xl bg-slate-50 p-3.5">
          <div>
            <label className="mb-1.5 inline-flex items-center text-sm font-semibold text-slate-800">
              <span>Время проведения</span>
              <FieldHelpTooltip
                label="Время проведения"
                text="Укажите дату и время начала. При необходимости добавьте время окончания. Для задания со свободным графиком выберите «В любое время до дедлайна»."
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScheduleMode("flexible")}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  scheduleMode === "flexible"
                    ? "border-[var(--kzn-blue)] bg-white text-[var(--kzn-blue)] shadow-xs"
                    : "border-slate-200 bg-transparent text-slate-600"
                }`}
              >
                В любое время до дедлайна
              </button>
              <button
                type="button"
                onClick={() => setScheduleMode("fixed")}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  scheduleMode === "fixed"
                    ? "border-[var(--kzn-blue)] bg-white text-[var(--kzn-blue)] shadow-xs"
                    : "border-slate-200 bg-transparent text-slate-600"
                }`}
              >
                Фиксированное расписание
              </button>
            </div>
          </div>

          {scheduleMode === "fixed" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-700">Начало проведения *</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Дата начала проведения"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                  <input
                    type="time"
                    aria-label="Время начала проведения"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-slate-700">Окончание (опционально)</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    aria-label="Дата окончания проведения"
                    min={startDate || undefined}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    placeholder={startDate}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                  <input
                    type="time"
                    aria-label="Время окончания проведения"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
          )}
          {errors.schedule && <p className="text-xs font-medium text-red-600">{errors.schedule}</p>}
        </div>

        {/* Срок выполнения и отправки отчёта */}
        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Срок выполнения и отправки отчёта *</span>
            <FieldHelpTooltip
              label="Срок выполнения и отправки отчёта"
              text="До указанной даты и времени житель должен выполнить задание и отправить подтверждение."
            />
          </label>
          <div className="grid max-w-sm grid-cols-2 gap-2">
            <input
              type="date"
              aria-label="Дата окончания приёма отчётов"
              min={getKazanDate()}
              value={deadlineDate}
              onChange={(e) => setDeadlineDate(e.target.value)}
              className={`rounded-xl border px-3 py-2 text-sm ${
                errors.deadline ? "border-red-400" : "border-slate-300"
              }`}
            />
            <input
              type="time"
              aria-label="Время окончания приёма отчётов"
              value={deadlineTime}
              onChange={(e) => setDeadlineTime(e.target.value)}
              className={`rounded-xl border px-3 py-2 text-sm ${
                errors.deadline ? "border-red-400" : "border-slate-300"
              }`}
            />
          </div>
          {errors.deadline && <p className="mt-1 text-xs font-medium text-red-600">{errors.deadline}</p>}
        </div>

        {/* Длительность и количество мест */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
              <span>Сколько времени займёт задание</span>
              <FieldHelpTooltip
                label="Сколько времени займёт задание"
                text="Укажите примерную длительность в минутах. Например, «15 минут»."
              />
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                step={1}
                value={durationStr}
                onChange={(e) => setDurationStr(e.target.value)}
                placeholder="Например: 15"
                className={`w-full rounded-xl border px-3 py-2 text-sm ${
                  errors.duration ? "border-red-400" : "border-slate-300"
                }`}
              />
              <span className="shrink-0 text-xs text-slate-500">минут</span>
            </div>
            {errors.duration && <p className="mt-1 text-xs font-medium text-red-600">{errors.duration}</p>}
          </div>

          <div>
            <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
              <span>Количество мест</span>
              <FieldHelpTooltip
                label="Количество мест"
                text="Укажите максимальное число участников, если количество мест ограничено."
              />
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={maxParticipantsStr}
              onChange={(e) => setMaxParticipantsStr(e.target.value)}
              placeholder="Без ограничения"
              className={`w-full rounded-xl border px-3 py-2 text-sm ${
                errors.maxParticipants ? "border-red-400" : "border-slate-300"
              }`}
            />
            {errors.maxParticipants && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.maxParticipants}</p>
            )}
          </div>
        </div>
      </section>

      {/* РАЗДЕЛ 3: Порядок выполнения */}
      <section className="kzn-card p-5 space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-base font-bold text-[var(--kzn-navy)]">3. Порядок выполнения</h2>
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Как выполнить задание *</span>
            <FieldHelpTooltip
              label="Как выполнить задание"
              text="Перечислите действия по порядку, от начала задания до отправки подтверждения."
            />
          </label>
          <textarea
            rows={3}
            value={stepsInstructions}
            onChange={(e) => setStepsInstructions(e.target.value)}
            placeholder={"1. Подойдите к точке выполнения.\n2. Выполните действие.\n3. Отправьте отчёт в приложении."}
            className={`w-full rounded-xl border p-3 text-sm focus:outline-none ${
              errors.stepsInstructions ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.stepsInstructions && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.stepsInstructions}</p>
          )}
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Обучение перед выполнением</span>
            <FieldHelpTooltip
              label="Обучение перед выполнением"
              text="Добавьте краткую памятку или ссылку на материал, который поможет выполнить задание."
            />
          </label>
          <textarea
            rows={2}
            value={trainingMaterial}
            onChange={(e) => setTrainingMaterial(e.target.value)}
            placeholder="Краткая инструкция или ссылка на памятку (необязательно)"
            className={`w-full rounded-xl border p-3 text-sm focus:outline-none ${
              errors.trainingMaterial ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.trainingMaterial && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.trainingMaterial}</p>
          )}
        </div>

        {/* Критерии проверки списком */}
        <div className="space-y-2.5">
          <label className="inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Условия выполнения и критерии проверки *</span>
            <FieldHelpTooltip
              label="Условия выполнения и критерии проверки"
              text="Опишите, что считается выполнением, что должно быть в подтверждении и по каким причинам отчёт могут вернуть."
            />
          </label>

          {/* 3 ориентира для организатора */}
          <div className="grid gap-2 rounded-xl bg-blue-50/60 p-3 text-xs text-slate-700 sm:grid-cols-3">
            <div>
              <span className="font-semibold text-[var(--kzn-navy)]">1. Ограничения участия:</span> кто и при
              каких условиях участвует
            </div>
            <div>
              <span className="font-semibold text-[var(--kzn-navy)]">2. Требования к подтверждению:</span>{" "}
              какие факты и фото нужны
            </div>
            <div>
              <span className="font-semibold text-[var(--kzn-navy)]">3. Причины возврата:</span> за что отчёт
              вернут на доработку
            </div>
          </div>

          <div className="space-y-2">
            {criteria.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-5 text-center text-xs font-bold text-slate-400">{idx + 1}.</span>
                <input
                  type="text"
                  value={item}
                  onChange={(e) => updateCriterion(idx, e.target.value)}
                  placeholder="Например: Указана станция метро Казани и описан результат прохода"
                  className={`flex-1 rounded-xl border px-3 py-2 text-sm focus:outline-none ${
                    errors.criteria ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => removeCriterion(idx)}
                  aria-label="Удалить критерий"
                  className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => addCriterion()}
              className="kzn-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить критерий
            </button>
            <span className="text-xs text-slate-400">Быстрые шаблоны:</span>
            {KAZAN_CRITERIA_EXAMPLES.slice(0, 3).map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => addCriterion(example)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
              >
                + {example}
              </button>
            ))}
          </div>

          {errors.criteria && <p className="text-xs font-medium text-red-600">{errors.criteria}</p>}
        </div>
      </section>

      {/* РАЗДЕЛ 4: Подтверждение и баллы */}
      <section className="kzn-card p-5 space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-base font-bold text-[var(--kzn-navy)]">4. Подтверждение и баллы</h2>
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Способ подтверждения *</span>
            <FieldHelpTooltip
              label="Способ подтверждения"
              text="Выберите доступный в проекте способ. Например, текстовый отчёт, встроенный мини-опрос или одноразовый код."
            />
          </label>
          <select
            value={verificationMode}
            onChange={(e) => handleModeChange(e.target.value as VerificationMode)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="manual">{TEXT_REPORT_VERIFICATION_LABEL}</option>
            <option value="poll">Встроенный мини-опрос (автоподтверждение)</option>
            <option value="code">Одноразовый офлайн-код (автоподтверждение)</option>
          </select>
          {errors.verificationMode && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.verificationMode}</p>
          )}
        </div>

        {verificationMode === "poll" && (
          <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
            <div className="font-semibold text-slate-700">Вопрос встроенного мини-опроса</div>
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            <div className="font-semibold text-slate-700">Варианты ответа (через запятую)</div>
            <input
              type="text"
              value={pollOptions}
              onChange={(e) => setPollOptions(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>
        )}

        {verificationMode === "code" && (
          <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs">
            <div className="font-semibold text-slate-700">Одноразовые коды (через запятую)</div>
            <input
              type="text"
              value={codesInput}
              onChange={(e) => setCodesInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
            />
          </div>
        )}

        {/* Чекбокс фото — только для способов, поддерживающих вложения */}
        {photoSupported && (
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={requiresPhoto}
                onChange={(e) => setRequiresPhoto(e.target.checked)}
                className="h-4 w-4 accent-[var(--kzn-green)]"
              />
              <span>Требовать фото в отчёте</span>
              <FieldHelpTooltip
                label="Требовать фото в отчёте"
                text="При включении житель должен приложить фото. Укажите, что именно должно быть видно на снимке."
              />
            </label>
            {requiresPhoto && (
              <div>
                <input
                  type="text"
                  value={photoNote}
                  onChange={(e) => setPhotoNote(e.target.value)}
                  placeholder="Уточните, что именно должно быть видно на снимке (например, экран нового турникета)"
                  className={`w-full rounded-xl border px-3 py-2 text-xs ${
                    errors.photoNote ? "border-red-400" : "border-slate-300"
                  }`}
                />
                {errors.photoNote && (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.photoNote}</p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={isOneTime}
              onChange={(e) => setIsOneTime(e.target.checked)}
              className="h-4 w-4 accent-[var(--kzn-green)]"
            />
            <span>Выполнить можно один раз</span>
            <FieldHelpTooltip
              label="Выполнить можно один раз"
              text="Один житель может получить баллы за это задание только один раз. Отчёт, возвращённый на доработку, можно отправить повторно."
            />
          </label>
        </div>

        <div className="max-w-xs">
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Баллы за выполнение *</span>
            <FieldHelpTooltip
              label="Баллы за выполнение"
              text="Укажите целое число от 1 до 10 000. Баллы начисляются после подтверждения."
            />
          </label>
          <input
            type="number"
            min={1}
            max={10000}
            step={1}
            value={pointsStr}
            onChange={(e) => setPointsStr(e.target.value)}
            className={`w-full rounded-xl border px-3 py-2 text-sm font-semibold ${
              errors.points ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.points && <p className="mt-1 text-xs font-medium text-red-600">{errors.points}</p>}
        </div>
      </section>

      {/* РАЗДЕЛ 5: Дополнительно */}
      <section className="kzn-card p-5 space-y-4">
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-base font-bold text-[var(--kzn-navy)]">5. Дополнительно</h2>
        </div>

        <div>
          <label className="mb-1 inline-flex items-center text-sm font-semibold text-slate-800">
            <span>Примечание для участников</span>
            <FieldHelpTooltip
              label="Примечание для участников"
              text="Добавьте полезную деталь. Например, что взять с собой или через какой вход пройти."
            />
          </label>
          <textarea
            rows={2}
            value={participantNote}
            onChange={(e) => setParticipantNote(e.target.value)}
            placeholder="Например: перчатки выдаются на месте, вход со стороны ул. Ершова"
            className={`w-full rounded-xl border p-3 text-sm focus:outline-none ${
              errors.participantNote ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
            }`}
          />
          {errors.participantNote && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.participantNote}</p>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3 pb-4">
        {editingTask && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Отмена
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="kzn-btn-primary inline-flex items-center gap-2 px-6 py-3 text-sm"
        >
          <Sparkles className="h-4 w-4" />
          <span>
            {saving
              ? "Отправка..."
              : editingTask
              ? "Отправить исправленное на модерацию"
              : "Отправить на модерацию"}
          </span>
        </button>
      </div>
    </form>
  );
}
