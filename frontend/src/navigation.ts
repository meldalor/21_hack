import type { ParticipationBucket } from "./types";

export type CatalogFilter = "all" | "address" | "multi" | "online";

export type ResidentRoute = {
  role: "resident";
  view: "catalog" | "my_tasks" | "rewards" | "shop";
  taskId: number | null;
  filter: CatalogFilter;
  bucket: ParticipationBucket;
};

export type OrganizerRoute = {
  role: "organizer";
  organizerId: number;
  view: "tasks" | "detail" | "create" | "edit" | "reports";
  taskId: number | null;
};

export type AppRoute = ResidentRoute | OrganizerRoute | { role: "moderator" } | { role: "not_found" };

function readId(value: string | null | undefined): number | null {
  const id = Number(value);
  return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
}

export function readRoute({ pathname, search }: Location): AppRoute {
  const path = pathname.replace(/\/+$/, "") || "/";
  const query = new URLSearchParams(search);
  const resident = /^\/(tasks|my-tasks|rewards)(?:\/([1-9]\d*))?$/.exec(path);
  if (path === "/" || path === "/shop" || resident) {
    const filter = query.get("format");
    const bucket = query.get("status");
    const taskId = readId(resident?.[2]);
    if (resident?.[2] && taskId === null) return { role: "not_found" };

    return {
      role: "resident",
      view: path === "/shop" ? "shop" : resident?.[1] === "rewards" ? "rewards" : resident?.[1] === "my-tasks" ? "my_tasks" : "catalog",
      taskId,
      filter: filter === "address" || filter === "multi" || filter === "online" ? filter : "all",
      bucket: bucket === "in_review" || bucket === "archive" ? bucket : "in_progress",
    };
  }

  if (path === "/moderator") return { role: "moderator" };

  const organizer = /^\/organizer\/([1-9]\d*)\/(tasks|reports)(?:\/(new|[1-9]\d*)(\/edit)?)?$/.exec(path);
  const organizerId = readId(organizer?.[1]);
  if (!organizer || organizerId === null) return { role: "not_found" };
  const [, , section, taskSegment, edit] = organizer;
  if (section === "reports" && !taskSegment) {
    return { role: "organizer", organizerId, view: "reports", taskId: readId(query.get("task")) };
  }
  if (section === "tasks") {
    if (!taskSegment || (taskSegment === "new" && !edit)) {
      return { role: "organizer", organizerId, view: taskSegment ? "create" : "tasks", taskId: null };
    }
    const taskId = readId(taskSegment);
    if (taskId !== null) return { role: "organizer", organizerId, view: edit ? "edit" : "detail", taskId };
  }
  return { role: "not_found" };
}

export function catalogPath(filter: CatalogFilter, taskId?: number): string {
  return `/tasks${taskId ? `/${taskId}` : ""}${filter === "all" ? "" : `?format=${filter}`}`;
}

export function myTasksPath(bucket: ParticipationBucket, taskId?: number): string {
  return `/my-tasks${taskId ? `/${taskId}` : ""}${bucket === "in_progress" ? "" : `?status=${bucket}`}`;
}

export function returnToPage(path: string) {
  const referrer = document.referrer ? new URL(document.referrer) : null;
  const previous = referrer ? referrer.pathname + referrer.search : "";
  if (window.history.length > 1 && referrer?.origin === window.location.origin &&
    (previous === path || (previous === "/" && path === "/tasks"))) {
    window.history.back();
  } else {
    window.location.assign(path);
  }
}
