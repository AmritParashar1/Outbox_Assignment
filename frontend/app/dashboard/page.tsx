"use client";

import { ApiError, apiFetch, DEMO_MODE } from "@/lib/api";
import {
  defaultScheduleValue,
  displayNameFromEmail,
  formatBadgeTime,
  formatRelative,
  stripHtml,
  toDatetimeLocal,
} from "@/lib/format";
import type { EmailRow, Sender, StatsResponse } from "@/lib/types";
import clsx from "clsx";
import {
  ArrowLeft,
  Bold,
  CalendarClock,
  ChevronDown,
  Clock3,
  Eraser,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Plus,
  Redo2,
  Send,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  UserPlus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

interface QuickOption {
  label: string;
  date: Date;
}

function buildQuickOptions(): QuickOption[] {
  const now = new Date();
  const options: QuickOption[] = [];

  const todayLate = new Date(now);
  todayLate.setHours(16, 0, 0, 0);
  if (todayLate.getTime() > now.getTime() + 60_000) {
    options.push({ label: "Today 4:00 PM", date: todayLate });
  }

  for (const [hour, label] of [
    [9, "Tomorrow 9:00 AM"],
    [13, "Tomorrow 1:00 PM"],
    [16, "Tomorrow 4:00 PM"],
  ] as const) {
    const date = new Date(now);
    date.setDate(now.getDate() + 1);
    date.setHours(hour, 0, 0, 0);
    options.push({ label, date });
  }

  return options;
}

export default function ComposePage() {
  const router = useRouter();

  const [senders, setSenders] = useState<Sender[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [senderId, setSenderId] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [scheduleAt, setScheduleAt] = useState<Date | null>(null);
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduleInput, setScheduleInput] = useState("");
  const [sending, setSending] = useState(false);

  const [showAddSender, setShowAddSender] = useState(false);
  const [newSenderName, setNewSenderName] = useState("");
  const [creatingSender, setCreatingSender] = useState(false);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const idempotencyKeyRef = useRef<string>("");

  const quickOptions = useMemo(buildQuickOptions, [showSchedule]);

  const load = useCallback(async () => {
    try {
      const [senderResponse, statsResponse] = await Promise.all([
        apiFetch<{ senders: Sender[] }>("/api/senders"),
        apiFetch<StatsResponse>("/api/emails/stats"),
      ]);
      setSenders(senderResponse.senders);
      setStats(statsResponse);
      setSenderId((current) =>
        current && senderResponse.senders.some((sender) => sender.id === current)
          ? current
          : (senderResponse.senders[0]?.id ?? ""),
      );
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not load workspace data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedSender = senders.find((sender) => sender.id === senderId) ?? null;
  const usage = stats?.senders.find((sender) => sender.id === senderId) ?? null;

  function syncBody() {
    setBody(editorRef.current?.innerHTML ?? "");
  }

  function exec(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncBody();
  }

  function insertLink() {
    const url = window.prompt("Link URL", "https://");
    if (url) exec("createLink", url);
  }

  function clearForm() {
    setTo("");
    setSubject("");
    setBody("");
    setScheduleAt(null);
    setShowSchedule(false);
    if (editorRef.current) editorRef.current.innerHTML = "";
    idempotencyKeyRef.current = "";
  }

  async function handleCreateSender() {
    setCreatingSender(true);
    try {
      const response = await apiFetch<{ sender: Sender }>("/api/senders", {
        method: "POST",
        body: JSON.stringify(newSenderName.trim() ? { name: newSenderName.trim() } : {}),
      });
      toast.success("Sender created", {
        description: `${response.sender.email} is ready.`,
      });
      setShowAddSender(false);
      setNewSenderName("");
      setSenderId(response.sender.id);
      await load();
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not create a sender.");
    } finally {
      setCreatingSender(false);
    }
  }

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault();

    if (!senderId) {
      toast.error("Add a sender first.");
      return;
    }
    if (!to.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
      toast.error("Enter a valid recipient email.");
      return;
    }
    if (!subject.trim()) {
      toast.error("Add a subject.");
      return;
    }
    if (!stripHtml(body).trim()) {
      toast.error("Write a message before sending.");
      return;
    }

    const idempotencyKey =
      idempotencyKeyRef.current ||
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    idempotencyKeyRef.current = idempotencyKey;

    const now = new Date();
    const isFuture = Boolean(scheduleAt && scheduleAt.getTime() > now.getTime() + 1000);
    const when = isFuture && scheduleAt ? scheduleAt : now;

    setSending(true);
    try {
      await apiFetch<{ email: EmailRow }>("/api/emails", {
        method: "POST",
        body: JSON.stringify({
          senderId,
          to: to.trim(),
          subject: subject.trim(),
          body,
          scheduledAt: when.toISOString(),
          idempotencyKey,
        }),
      });

      toast.success(isFuture ? "Email scheduled" : "Email queued", {
        description: isFuture
          ? `It will be sent ${formatRelative(when.toISOString())}.`
          : "It will be sent as soon as a worker slot is available.",
      });
      idempotencyKeyRef.current = "";
      router.push("/dashboard/scheduled");
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not schedule the email.");
    } finally {
      setSending(false);
    }
  }

  function applySchedule() {
    const date = new Date(scheduleInput);
    if (Number.isNaN(date.getTime())) {
      toast.error("Pick a valid date and time.");
      return;
    }
    if (date.getTime() < Date.now()) {
      toast.error("Pick a time in the future.");
      return;
    }
    setScheduleAt(date);
    setShowSchedule(false);
    toast.success(`Will send ${formatRelative(date.toISOString())}`);
  }

  return (
    <div className="relative">
      {DEMO_MODE && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
          Demo mode — scheduling and sending are simulated in your browser. No real emails
          are sent.
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => router.push("/dashboard/scheduled")}
            className="icon-btn"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="truncate text-lg font-semibold text-gray-900">Compose New Email</h1>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setScheduleInput(
                scheduleAt ? toDatetimeLocal(scheduleAt) : defaultScheduleValue(),
              );
              setShowSchedule((current) => !current);
            }}
            className={clsx("icon-btn", (showSchedule || scheduleAt) && "bg-brand-50 !text-brand-600")}
            title="Schedule send"
          >
            <Clock3 className="h-4 w-4" />
          </button>
          <button type="button" onClick={clearForm} className="icon-btn" title="Discard draft">
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={sending || loading || senders.length === 0}
            className="btn-primary ml-1 !h-9 !px-5 !py-0 text-[13px]"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Send
          </button>
        </div>
      </div>

      {scheduleAt && (
        <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-medium text-brand-700">
          <CalendarClock className="h-3 w-3" />
          Scheduled for {formatBadgeTime(scheduleAt.toISOString())}
          <button
            type="button"
            onClick={() => setScheduleAt(null)}
            className="ml-0.5 rounded-full p-0.5 hover:bg-brand-100"
            aria-label="Clear schedule"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {showSchedule && (
        <>
          <button
            type="button"
            aria-label="Close schedule"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setShowSchedule(false)}
          />
          <div className="absolute right-0 top-14 z-40 w-[300px] rounded-xl border border-gray-200 bg-white p-4 shadow-popover animate-pop-in">
            <p className="text-sm font-semibold text-gray-900">Send Later</p>

            <label className="mt-4 block text-[11px] font-medium text-gray-500" htmlFor="schedule-time">
              Pick date &amp; time
            </label>
            <input
              id="schedule-time"
              type="datetime-local"
              value={scheduleInput}
              min={toDatetimeLocal(new Date())}
              onChange={(event) => setScheduleInput(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-200 px-3 py-2 text-[12px] text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/10"
            />

            <div className="mt-3 space-y-0.5">
              {quickOptions.map((option) => {
                const selected =
                  scheduleAt && Math.abs(scheduleAt.getTime() - option.date.getTime()) < 60_000;
                return (
                  <button
                    key={option.label}
                    type="button"
                    onClick={() => setScheduleInput(toDatetimeLocal(option.date))}
                    className={clsx(
                      "w-full rounded-md px-2 py-1.5 text-left text-[12px] transition",
                      selected
                        ? "bg-brand-50 font-semibold text-brand-700"
                        : "text-gray-600 hover:bg-gray-50",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-gray-100 pt-3">
              <button
                type="button"
                onClick={() => setShowSchedule(false)}
                className="rounded-full px-3 py-1.5 text-[12px] font-medium text-gray-500 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applySchedule}
                className="rounded-full bg-brand-50 px-3.5 py-1.5 text-[12px] font-semibold text-brand-700 hover:bg-brand-100"
              >
                Done
              </button>
            </div>
          </div>
        </>
      )}

      <form
        onSubmit={handleSubmit}
        onKeyDown={(event) => {
          const target = event.target as HTMLElement;
          if (event.key === "Enter" && target.tagName === "INPUT") {
            event.preventDefault();
          }
        }}
        className="mt-6 max-w-3xl"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 py-2.5">
          <span className="w-14 shrink-0 text-[13px] font-medium text-gray-600">From</span>
          <div className="relative">
            <select
              value={senderId}
              onChange={(event) => setSenderId(event.target.value)}
              disabled={loading || senders.length === 0}
              className="appearance-none rounded-full border border-transparent bg-[#f3f4f6] py-2 pl-3.5 pr-9 text-[12px] font-medium text-gray-800 outline-none focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-500/10"
            >
              {senders.length === 0 && <option value="">No senders yet</option>}
              {senders.map((sender) => (
                <option key={sender.id} value={sender.id}>
                  {sender.email}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
          </div>
          <button
            type="button"
            onClick={() => setShowAddSender(true)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline"
          >
            <Plus className="h-3 w-3" />
            Add sender
          </button>
        </div>

        <div className="flex items-center gap-3 border-b border-gray-100 py-3">
          <label htmlFor="to" className="w-14 shrink-0 text-[13px] font-medium text-gray-600">
            To
          </label>
          <input
            id="to"
            type="email"
            required
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="recipient@company.com"
            className="flex-1 bg-transparent text-[13px] text-gray-900 outline-none placeholder:text-gray-400"
          />
          {to.includes("@") && (
            <span className="hidden text-[10px] text-gray-400 sm:inline">
              {displayNameFromEmail(to)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 border-b border-gray-100 py-3">
          <label htmlFor="subject" className="w-14 shrink-0 text-[13px] font-medium text-gray-600">
            Subject
          </label>
          <input
            id="subject"
            type="text"
            required
            maxLength={300}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Subject"
            className="flex-1 bg-transparent text-[13px] text-gray-900 outline-none placeholder:text-gray-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 text-[11px] text-gray-500">
          <span className="flex items-center gap-1.5">
            Hourly limit
            <span className="inline-flex min-w-[44px] justify-center rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-800">
              {usage?.limit ?? "—"}
            </span>
            emails
          </span>
          <span className="flex items-center gap-1.5">
            Used this hour
            <span className="inline-flex min-w-[44px] justify-center rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-800">
              {usage?.used ?? 0}
            </span>
          </span>
          {stats && (
            <span className="text-gray-400">
              window resets {formatRelative(stats.windowEnd)}
            </span>
          )}
        </div>

        <div className="mt-1 overflow-hidden rounded-2xl border border-gray-200 bg-[#f8f9fa]">
          <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-white px-2 py-1.5">
            <ToolbarButton icon={Undo2} label="Undo" onClick={() => exec("undo")} />
            <ToolbarButton icon={Redo2} label="Redo" onClick={() => exec("redo")} />
            <span className="mx-1 h-5 w-px bg-gray-200" />
            <ToolbarButton icon={Bold} label="Bold" onClick={() => exec("bold")} />
            <ToolbarButton icon={Italic} label="Italic" onClick={() => exec("italic")} />
            <ToolbarButton icon={Underline} label="Underline" onClick={() => exec("underline")} />
            <ToolbarButton
              icon={Strikethrough}
              label="Strikethrough"
              onClick={() => exec("strikeThrough")}
            />
            <span className="mx-1 h-5 w-px bg-gray-200" />
            <ToolbarButton
              icon={List}
              label="Bulleted list"
              onClick={() => exec("insertUnorderedList")}
            />
            <ToolbarButton
              icon={ListOrdered}
              label="Numbered list"
              onClick={() => exec("insertOrderedList")}
            />
            <span className="mx-1 h-5 w-px bg-gray-200" />
            <ToolbarButton icon={Link2} label="Insert link" onClick={insertLink} />
            <ToolbarButton icon={Eraser} label="Clear formatting" onClick={() => exec("removeFormat")} />
          </div>

          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label="Email body"
            data-placeholder="Type your Reply..."
            onInput={syncBody}
            onBlur={syncBody}
            className="rich-editor min-h-[340px] px-4 py-4 text-[13px] leading-6 text-gray-800"
          />
        </div>

        <div className="mt-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-[11px] leading-relaxed text-gray-400">
            {selectedSender
              ? `Sending as ${selectedSender.email} · via Ethereal SMTP`
              : "Add a sender to start sending."}
          </p>
          <button
            type="submit"
            disabled={sending || loading || senders.length === 0}
            className="btn-primary !h-10 !px-6"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {scheduleAt ? "Schedule" : "Send"}
          </button>
        </div>
      </form>

      {showAddSender && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-5">
          <button
            type="button"
            aria-label="Close"
            className="absolute inset-0 bg-gray-900/30 backdrop-blur-sm"
            onClick={() => setShowAddSender(false)}
          />
          <div className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-popover animate-pop-in">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-gray-900">Add a sender</h2>
                <p className="mt-1 text-[12px] text-gray-500">
                  Creates a real Ethereal SMTP inbox with its own credentials.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowAddSender(false)}
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="label mt-4 block" htmlFor="sender-name">
              Display name (optional)
            </label>
            <input
              id="sender-name"
              className="input mt-1.5"
              placeholder="Ava from Outbox"
              maxLength={80}
              value={newSenderName}
              onChange={(event) => setNewSenderName(event.target.value)}
            />
            <button
              type="button"
              onClick={() => void handleCreateSender()}
              disabled={creatingSender}
              className="btn-primary mt-4 w-full"
            >
              {creatingSender ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {creatingSender ? "Creating sender…" : "Create sender"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ToolbarButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Bold;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
