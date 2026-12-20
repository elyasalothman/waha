import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import {
  TRACKS,
  completeLesson,
  emptyProgress,
  getLesson,
  levelForPoints,
  loadProgress,
  overallProgress,
  saveProgress,
  scoreQuiz,
  todayKey,
  trackProgress,
  type HissatiProgress,
  type Lesson,
  type QuizResult,
  type Track,
} from "@/lib/hissati";
import {
  fetchServerHissatiProgress,
  isEmptyProgress,
  mergeProgress,
  pushServerHissatiProgress,
} from "@/lib/hissati-sync";
import { cn } from "@/lib/cn";

function Bar({ ratio, className }: { ratio: number; className?: string }) {
  return (
    <div className={cn("h-2.5 overflow-hidden rounded-full bg-surface-2", className)}>
      <div
        className="h-full rounded-full bg-primary transition-all duration-500"
        style={{ width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%` }}
      />
    </div>
  );
}

function pct(score: number) {
  return `${Math.round(score * 100)}%`;
}

export function HissatiApp() {
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;
  const [progress, setProgress] = useState<HissatiProgress>(() => emptyProgress());
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [reconciledFor, setReconciledFor] = useState<string | null>(null);
  const [openLessonId, setOpenLessonId] = useState<string | null>(null);
  const progressRef = useRef<HissatiProgress>(progress);
  const lastSyncedJsonRef = useRef<string | null>(null);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  // Load once the session resolves; the key is namespaced per user (guest when signed out).
  // Local-first: local progress shows instantly, then (signed-in only) the
  // server copy is fetched and merged monotonically — the merge can never lose
  // lessons, points or streak data. Guests stay purely local, exactly as before.
  useEffect(() => {
    if (isPending) return;
    const key = userId ?? "guest";
    setReconciledFor(null);
    lastSyncedJsonRef.current = null;
    setProgress(loadProgress(userId));
    setLoadedFor(key);
    if (!userId) {
      setReconciledFor(key);
      return;
    }
    let cancelled = false;
    void fetchServerHissatiProgress().then((server) => {
      if (cancelled) return;
      const local = progressRef.current;
      if (!server) {
        // Server unreachable: local copy stands; later changes retry the push.
        setReconciledFor(key);
        return;
      }
      if (!server.progress) {
        // Nothing stored yet: seed the server from local progress.
        if (isEmptyProgress(local)) {
          lastSyncedJsonRef.current = JSON.stringify(local);
        } else {
          void pushServerHissatiProgress(local, new Date().toISOString()).then((ok) => {
            if (ok) lastSyncedJsonRef.current = JSON.stringify(local);
          });
        }
        setReconciledFor(key);
        return;
      }
      const merged = mergeProgress(local, server.progress);
      lastSyncedJsonRef.current = JSON.stringify(server.progress);
      if (JSON.stringify(merged) !== JSON.stringify(server.progress)) {
        // Local contributed something the server lacked: adopt the merge
        // locally; the write-through effect below pushes it to the server.
        setProgress(merged);
      }
      setReconciledFor(key);
    });
    return () => {
      cancelled = true;
    };
  }, [isPending, userId]);

  useEffect(() => {
    if (loadedFor === null) return;
    saveProgress(progress, userId);
  }, [progress, userId, loadedFor]);

  // Write-through (debounced) for signed-in users, only after the initial
  // reconcile so a stale local copy can never overwrite newer server progress.
  // Failures are silent: local progress is untouched and the next change retries.
  useEffect(() => {
    if (!userId || loadedFor === null || reconciledFor !== loadedFor) return;
    const json = JSON.stringify(progress);
    if (json === lastSyncedJsonRef.current) return;
    const timer = window.setTimeout(() => {
      void pushServerHissatiProgress(progress, new Date().toISOString()).then((ok) => {
        if (ok) lastSyncedJsonRef.current = json;
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [progress, userId, loadedFor, reconciledFor]);

  const level = levelForPoints(progress.totalPoints);
  const overall = overallProgress(progress);
  const open = openLessonId ? getLesson(openLessonId) : undefined;

  if (isPending || loadedFor === null) {
    return <p className="py-8 text-center text-muted">جارٍ تجهيز حصّتك…</p>;
  }

  if (open) {
    return (
      <LessonView
        key={open.lesson.id}
        lesson={open.lesson}
        track={open.track}
        bestScore={progress.completed[open.lesson.id]?.score}
        onBack={() => setOpenLessonId(null)}
        onComplete={(result) => setProgress((p) => completeLesson(p, open.lesson.id, result, todayKey()))}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-display text-2xl">
              {level.name}
              <span className="text-base text-muted"> · المستوى {level.level}</span>
            </p>
            <p className="mt-1 text-sm text-muted">
              {progress.totalPoints} نقطة
              {level.nextAt !== null
                ? ` · تبقّى ${level.nextAt - progress.totalPoints} نقطة للمستوى التالي`
                : " · وصلت القمة، ما شاء الله!"}
            </p>
          </div>
          <div className="flex gap-2 text-center">
            <div className="rounded-lg border border-border bg-bg px-3 py-2">
              <div className="font-mono text-lg tabular-nums">{progress.streak}</div>
              <div className="text-xs text-muted">يوم سلسلة 🔥</div>
            </div>
            <div className="rounded-lg border border-border bg-bg px-3 py-2">
              <div className="font-mono text-lg tabular-nums">
                {overall.done}/{overall.total}
              </div>
              <div className="text-xs text-muted">درس مكتمل</div>
            </div>
          </div>
        </div>
        <Bar ratio={level.progress} className="mt-4" />
        <p className="mt-3 text-sm text-muted">
          {overall.done === 0
            ? "أهلًا بك في حصّتك! اختر مسارًا وابدأ أول درس — خمس دقائق اليوم تصنع عادة الغد."
            : overall.ratio >= 1
              ? "أنهيت كل المسارات! أعد أي اختبار وارفع درجاتك إلى الكمال."
              : "تقدّم جميل! أكمل درسًا اليوم لتحافظ على سلسلتك مشتعلة."}
        </p>
      </section>

      {TRACKS.map((track) => (
        <TrackCard
          key={track.id}
          track={track}
          progress={progress}
          onOpen={(lessonId) => setOpenLessonId(lessonId)}
        />
      ))}

      <p className="text-center text-xs text-muted">
        {userId
          ? "تقدّمك محفوظ على هذا الجهاز ويُزامَن مع حسابك على أجهزتك الأخرى. "
          : "تقدّمك محفوظ على هذا الجهاز تحت حسابك. "}
        أكمل أي درس بدرجة 60% فأكثر لتجمع نقاطه، والدرجة الكاملة تمنحك مكافأة إضافية.
      </p>
    </div>
  );
}

function TrackCard({
  track,
  progress,
  onOpen,
}: {
  track: Track;
  progress: HissatiProgress;
  onOpen: (lessonId: string) => void;
}) {
  const tp = trackProgress(progress, track);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl">{track.title}</h2>
        <span className="text-sm text-muted">
          {tp.done} من {tp.total} دروس
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">{track.blurb}</p>
      <Bar ratio={tp.ratio} className="mt-3" />
      <ul className="mt-4 space-y-2">
        {track.lessons.map((lesson, i) => {
          const result = progress.completed[lesson.id];
          return (
            <li key={lesson.id}>
              <button
                type="button"
                onClick={() => onOpen(lesson.id)}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-border bg-bg p-3 text-start transition-colors hover:border-primary"
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-full border text-sm font-medium",
                    result
                      ? "border-primary bg-primary text-primary-fg"
                      : "border-border text-muted",
                  )}
                >
                  {result ? "✓" : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{lesson.title}</span>
                  <span className="block text-xs text-muted">
                    نحو {lesson.minutes} دقائق · {lesson.quiz.length} أسئلة
                    {result ? ` · أفضل درجة ${pct(result.score)}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-primary">{result ? "راجع" : "ابدأ"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LessonView({
  lesson,
  track,
  bestScore,
  onBack,
  onComplete,
}: {
  lesson: Lesson;
  track: Track;
  bestScore?: number;
  onBack: () => void;
  onComplete: (result: QuizResult) => void;
}) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => lesson.quiz.map(() => null));
  const [result, setResult] = useState<QuizResult | null>(null);
  const allAnswered = useMemo(() => answers.every((a) => a !== null), [answers]);

  function submit() {
    const scored = scoreQuiz(lesson, answers);
    setResult(scored);
    if (scored.passed) onComplete(scored);
  }

  function retry() {
    setAnswers(lesson.quiz.map(() => null));
    setResult(null);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <button type="button" onClick={onBack} className="min-h-11 text-sm text-primary">
        → كل المسارات
      </button>

      <header>
        <p className="text-sm text-muted">{track.title}</p>
        <h2 className="mt-1 font-display text-2xl">{lesson.title}</h2>
        <p className="mt-1 text-sm text-muted">
          نحو {lesson.minutes} دقائق قراءة ثم اختبار من {lesson.quiz.length} أسئلة
          {bestScore !== undefined ? ` · أفضل درجة لك: ${pct(bestScore)}` : ""}
        </p>
        <p className="mt-3 leading-8">{lesson.intro}</p>
      </header>

      {lesson.sections.map((section) => (
        <section key={section.heading} className="rounded-xl border border-border bg-surface p-4">
          <h3 className="font-display text-lg">{section.heading}</h3>
          {section.body.split("\n\n").map((para, i) => (
            <p key={i} className="mt-2 leading-8">
              {para}
            </p>
          ))}
        </section>
      ))}

      <section className="space-y-4">
        <h3 className="font-display text-xl">اختبر نفسك 🎯</h3>
        {lesson.quiz.map((q, qi) => {
          const chosen = answers[qi];
          const showFeedback = result !== null;
          return (
            <fieldset key={q.id} className="rounded-xl border border-border bg-surface p-4">
              <legend className="px-1 font-medium">
                {qi + 1}. {q.prompt}
              </legend>
              <div className="mt-2 space-y-2">
                {q.choices.map((choice, ci) => {
                  const isCorrect = ci === q.correctIndex;
                  const isChosen = chosen === ci;
                  return (
                    <button
                      key={ci}
                      type="button"
                      disabled={showFeedback}
                      onClick={() =>
                        setAnswers((prev) => prev.map((a, i) => (i === qi ? ci : a)))
                      }
                      className={cn(
                        "block min-h-11 w-full rounded-lg border p-3 text-start transition-colors",
                        showFeedback && isCorrect
                          ? "border-primary bg-primary/10 font-medium"
                          : showFeedback && isChosen
                            ? "border-danger bg-danger/10"
                            : isChosen
                              ? "border-primary bg-primary/10"
                              : "border-border bg-bg hover:border-primary",
                      )}
                    >
                      {choice}
                      {showFeedback && isCorrect ? " ✓" : showFeedback && isChosen ? " ✗" : ""}
                    </button>
                  );
                })}
              </div>
              {showFeedback && (
                <p className="mt-3 rounded-lg bg-surface-2 p-3 text-sm leading-7">
                  {chosen === q.correctIndex ? "أحسنت! " : "الإجابة الصحيحة موضحة أعلاه. "}
                  {q.explanation}
                </p>
              )}
            </fieldset>
          );
        })}

        {result === null ? (
          <Button onClick={submit} disabled={!allAnswered} className="w-full">
            {allAnswered ? "صحّح إجاباتي" : "أجب عن كل الأسئلة أولًا"}
          </Button>
        ) : (
          <div
            className={cn(
              "rounded-xl border p-4 text-center",
              result.passed ? "border-primary bg-primary/10" : "border-border bg-surface",
            )}
            role="status"
          >
            <p className="font-display text-xl">
              {result.passed
                ? result.score >= 1
                  ? "درجة كاملة! هذا إتقان حقيقي 🏆"
                  : "أحسنت، أكملت الدرس! 🎉"
                : "قريب جدًا — راجع الأقسام وحاول مرة أخرى 💪"}
            </p>
            <p className="mt-1 text-sm text-muted">
              أجبت عن {result.correct} من {result.total} إجابات صحيحة ({pct(result.score)})
              {result.passed ? ` · كسبت حتى ${result.points} نقطة لهذا الدرس` : " · النجاح من 60%"}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={retry}>
                إعادة الاختبار
              </Button>
              <Button onClick={onBack}>عودة للمسارات</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
