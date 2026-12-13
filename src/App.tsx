import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  type AnalyzeResponse,
  type BriefItem,
  type BriefStatus,
  type ClientQuestion,
  type DeliverableCheck,
  type DiffResponse,
  type ItemCategory,
  type QuestionPriority,
  type VagueFlag,
} from './shared/types.ts';
import { findExactQuote, runRulesOnlyAnalysis } from './shared/quoteLock.ts';
import { SAMPLE_REQUESTS } from './shared/samples.ts';
import { SourceViewer } from './components/SourceViewer.tsx';
import { ScopeItemsPanel } from './components/ScopeItemsPanel.tsx';
import { QuestionsPanel } from './components/QuestionsPanel.tsx';
import { ChecklistPanel } from './components/ChecklistPanel.tsx';
import { ReplyDiffView } from './components/ReplyDiffView.tsx';
import { CopyBriefView } from './components/CopyBriefView.tsx';
import { formatBriefMarkdown } from './utils/formatBrief.ts';

type TopView = 'review' | 'diff' | 'export';
type RightTab = 'items' | 'questions' | 'checklist' | 'draft';

export default function App() {
  const initialSample = SAMPLE_REQUESTS[0];
  const initialAnalysis = useMemo(
    () => runRulesOnlyAnalysis(initialSample.requestText),
    [initialSample.requestText]
  );

  const [topView, setTopView] = useState<TopView>('review');
  const [rightTab, setRightTab] = useState<RightTab>('items');
  const [sourceMode, setSourceMode] = useState<'highlight' | 'edit'>('highlight');

  const [activeSampleId, setActiveSampleId] = useState<string | null>(initialSample.id);
  const [requestText, setRequestText] = useState<string>(initialSample.requestText);
  const [analyzedText, setAnalyzedText] = useState<string>(initialSample.requestText);

  const [engine, setEngine] = useState<'ai' | 'rules'>('rules');
  const [projectTitle, setProjectTitle] = useState<string>(initialAnalysis.projectTitle);
  const [executiveSummary, setExecutiveSummary] = useState<string>(initialAnalysis.executiveSummary);
  const [summaryEdited, setSummaryEdited] = useState(false);

  const [items, setItems] = useState<BriefItem[]>(initialAnalysis.items);
  const [vagueFlags, setVagueFlags] = useState<VagueFlag[]>(initialAnalysis.vagueFlags);
  const [questions, setQuestions] = useState<ClientQuestion[]>(initialAnalysis.questions);
  const [checklist, setChecklist] = useState<DeliverableCheck[]>(initialAnalysis.checklist);
  const [quoteLockStats, setQuoteLockStats] = useState(initialAnalysis.quoteLockStats);
  const [injectionWarning, setInjectionWarning] = useState(initialAnalysis.injectionWarning);

  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [activeFlagId, setActiveFlagId] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<{
    message: string;
    canFallbackToRules?: boolean;
  } | null>(null);

  // Stretch feature state: Reply Diff
  const [replyText, setReplyText] = useState<string>('');
  const [diffResult, setDiffResult] = useState<DiffResponse | null>(null);
  const [isDiffing, setIsDiffing] = useState(false);
  const [diffError, setDiffError] = useState<{
    message: string;
    canFallbackToRules?: boolean;
  } | null>(null);
  const [diffApplied, setDiffApplied] = useState(false);
  const [appliedReplyText, setAppliedReplyText] = useState<string>('');

  const [draftCopied, setDraftCopied] = useState(false);

  const activeSample = SAMPLE_REQUESTS.find((s) => s.id === activeSampleId) ?? null;

  const liveStats = useMemo(() => {
    const confirmed = items.filter((i) => i.status === 'confirmed').length;
    const unclear = items.filter((i) => i.status === 'unclear').length;
    const missing = items.filter((i) => i.status === 'missing').length;
    const verified = items.filter((i) => i.quoteVerified).length;
    const edited =
      items.filter((i) => i.userEdited).length +
      questions.filter((q) => q.userEdited).length +
      checklist.filter((c) => c.userEdited).length +
      (summaryEdited ? 1 : 0);
    return { confirmed, unclear, missing, verified, edited };
  }, [items, questions, checklist, summaryEdited]);

  const draftPreview = useMemo(
    () =>
      formatBriefMarkdown({
        projectTitle,
        executiveSummary,
        items,
        vagueFlags,
        checklist,
        questions,
        sections: {
          summary: true,
          confirmed: true,
          unclear: true,
          missing: true,
          vagueTerms: true,
          checklist: true,
          questions: true,
        },
      }),
    [projectTitle, executiveSummary, items, vagueFlags, checklist, questions]
  );

  function applyAnalysis(data: AnalyzeResponse, sourceText: string) {
    setEngine(data.engine);
    setAnalyzedText(sourceText);
    setProjectTitle(data.projectTitle);
    setExecutiveSummary(data.executiveSummary);
    setSummaryEdited(false);
    setItems(data.items);
    setVagueFlags(data.vagueFlags);
    setQuestions(data.questions);
    setChecklist(data.checklist);
    setQuoteLockStats(data.quoteLockStats);
    setInjectionWarning(data.injectionWarning);
    setActiveItemId(null);
    setActiveFlagId(null);
    setSourceMode('highlight');
    setRightTab('items');
    setDiffResult(null);
    setDiffApplied(false);
    setAppliedReplyText('');
  }

  async function handleAnalyze(mode: 'ai' | 'rules', overrideText?: string) {
    const textToUse = (overrideText ?? requestText).trim();
    if (textToUse.length < 5) {
      setAnalyzeError({ message: 'Please paste a client request of at least 5 characters.' });
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestText: textToUse, mode }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAnalyzeError({
          message: data.error || 'Could not analyze this request.',
          canFallbackToRules: Boolean(data.canFallbackToRules),
        });
        return;
      }

      applyAnalysis(data as AnalyzeResponse, textToUse);
    } catch {
      setAnalyzeError({
        message: 'Could not reach the analysis server. Please try again or run a rules-only review.',
        canFallbackToRules: true,
      });
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleLoadSample(sampleId: string) {
    const sample = SAMPLE_REQUESTS.find((s) => s.id === sampleId);
    if (!sample) return;
    setActiveSampleId(sample.id);
    setRequestText(sample.requestText);
    setReplyText('');
    setAnalyzeError(null);
    setDiffError(null);
    const rulesPreview = runRulesOnlyAnalysis(sample.requestText);
    applyAnalysis(rulesPreview, sample.requestText);
  }

  function handleNewRequest() {
    setTopView('review');
    setActiveSampleId(null);
    setRequestText('');
    setAnalyzedText('');
    setReplyText('');
    setDiffResult(null);
    setDiffApplied(false);
    setAppliedReplyText('');
    setAnalyzeError(null);
    setDiffError(null);
    setSourceMode('edit');
    setItems([]);
    setVagueFlags([]);
    setQuestions([]);
    setChecklist([]);
    setProjectTitle('Untitled Project Brief');
    setExecutiveSummary('');
    setSummaryEdited(false);
    setInjectionWarning(false);
    setQuoteLockStats({ totalChecked: 0, verifiedQuotes: 0, downgradedCount: 0 });
  }

  function handleUpdateItem(itemId: string, patch: Partial<BriefItem>) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const nextQuote = patch.quote !== undefined ? patch.quote : item.quote;
        const origMatch = findExactQuote(analyzedText, nextQuote);
        const replyMatch =
          !origMatch.found && appliedReplyText
            ? findExactQuote(appliedReplyText, nextQuote)
            : { found: false, exactQuote: '', start: null, end: null };

        const match = origMatch.found ? origMatch : replyMatch;
        const source: 'original' | 'reply' = origMatch.found
          ? 'original'
          : replyMatch.found
          ? 'reply'
          : item.quoteSource;

        return {
          ...item,
          ...patch,
          quote: match.found ? match.exactQuote : nextQuote,
          quoteVerified: match.found,
          quoteStart: match.found ? match.start : null,
          quoteEnd: match.found ? match.end : null,
          quoteSource: source,
          quoteLockDowngraded: false,
          quoteLockReason: undefined,
          userEdited: true,
        };
      })
    );
  }

  function handleRevertItem(itemId: string) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId || !item.originalProposal) return item;
        const match = findExactQuote(analyzedText, item.originalProposal.quote);
        return {
          ...item,
          status: item.originalProposal.status,
          summary: item.originalProposal.summary,
          quote: match.found ? match.exactQuote : item.originalProposal.quote,
          quoteVerified: match.found,
          quoteStart: match.start,
          quoteEnd: match.end,
          quoteSource: 'original',
          userEdited: false,
        };
      })
    );
  }

  function handleAddItem(input: {
    category: ItemCategory;
    title: string;
    status: BriefStatus;
    summary: string;
    quote: string;
  }) {
    const match = findExactQuote(analyzedText, input.quote);
    const id = `custom-${Date.now()}`;
    setItems((prev) => [
      {
        id,
        category: input.category,
        title: input.title,
        status: input.status,
        summary: input.summary,
        quote: match.found ? match.exactQuote : input.quote,
        quoteVerified: match.found,
        quoteStart: match.start,
        quoteEnd: match.end,
        quoteSource: 'original',
        quoteLockDowngraded: false,
        reason: match.found ? 'Added manually with exact source quote.' : 'Added manually by reviewer.',
        userEdited: true,
      },
      ...prev,
    ]);
  }

  function handleDeleteItem(itemId: string) {
    setItems((prev) => prev.filter((i) => i.id !== itemId));
    if (activeItemId === itemId) setActiveItemId(null);
  }

  async function handleRunDiff(mode: 'ai' | 'rules') {
    if (!analyzedText.trim() || replyText.trim().length < 3) return;
    setIsDiffing(true);
    setDiffError(null);
    setDiffApplied(false);

    try {
      const res = await fetch('/api/diff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalText: analyzedText,
          replyText: replyText.trim(),
          currentItems: items,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDiffError({
          message: data.error || 'Could not compare the client reply.',
          canFallbackToRules: Boolean(data.canFallbackToRules),
        });
        return;
      }
      setDiffResult(data as DiffResponse);
    } catch {
      setDiffError({
        message: 'Could not reach the server. Please retry or run a rules-only comparison.',
        canFallbackToRules: true,
      });
    } finally {
      setIsDiffing(false);
    }
  }

  function handleApplyDiff(result: DiffResponse) {
    setItems(result.updatedItems);
    setQuestions(result.remainingQuestions);
    setAppliedReplyText(replyText.trim());
    setVagueFlags((prev) => [
      ...prev.filter((f) => f.source === 'original'),
      ...result.newVagueFlags,
    ]);
    setQuoteLockStats({
      totalChecked: result.quoteLockStats.totalChecked,
      verifiedQuotes: result.updatedItems.filter((i) => i.quoteVerified).length,
      downgradedCount: result.quoteLockStats.downgradedCount,
    });
    setExecutiveSummary(
      `${executiveSummary.replace(/\s*\[Updated after client reply.*\]$/, '')} Updated after client reply: ${result.summary}`
    );
    setDiffApplied(true);
    setTopView('review');
    setRightTab('items');
  }

  async function handleCopyDraft() {
    try {
      await navigator.clipboard.writeText(draftPreview);
      setDraftCopied(true);
      setTimeout(() => setDraftCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleSelectItemFromAnywhere(itemId: string) {
    setActiveFlagId(null);
    setActiveItemId(itemId);
    setSourceMode('highlight');
    setRightTab('items');
  }

  function handleSelectFlag(flag: VagueFlag) {
    setActiveItemId(null);
    setActiveFlagId((prev) => (prev === flag.id ? null : flag.id));
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F1B2D] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8 h-16">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => setTopView('review')}
            className="font-display text-[19px] font-bold tracking-tight text-[#0F1B2D] whitespace-nowrap shrink-0 cursor-pointer"
          >
            BriefReady
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="flex items-center gap-6 sm:gap-8 text-[14px] font-medium">
            {(
              [
                ['review', 'Review'],
                ['diff', 'Reply Diff'],
                ['export', 'Copy Brief'],
              ] as const
            ).map(([view, label]) => {
              const active = topView === view;
              return (
                <button
                  key={view}
                  type="button"
                  onClick={() => setTopView(view)}
                  className={`relative py-5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-[#0F1B2D]' : 'text-slate-500 hover:text-[#0F1B2D]'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1D4ED8]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleNewRequest}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F1B2D] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#1E293B] cursor-pointer"
            >
              New Request
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 lg:px-8 py-6">
        {topView === 'review' && (
          <div className="space-y-6">
            {/* Compact header strip: headline + samples + upfront privacy note */}
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-1.5 max-w-2xl">
                <h1 className="font-display text-[clamp(1.5rem,2.4vw,2rem)] font-bold tracking-tight text-[#0F1B2D] leading-tight text-balance">
                  Know what was said. Ask what wasn’t.
                </h1>
                <p className="text-[13px] text-slate-600">
                  No login or database. Client text is sent to the AI model only when you run AI analysis — remove passwords, API keys, or secrets first.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="text-slate-500 mr-1">Try a sample:</span>
                {SAMPLE_REQUESTS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleLoadSample(sample.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                      activeSampleId === sample.id
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            {injectionWarning && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-4 py-3 text-[13px] text-[#78350F]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                <span>
                  This pasted message contains text resembling instructions to the AI. BriefReady treats all client text strictly as untrusted data and verifies every Confirmed label with Quote Lock.
                </span>
              </div>
            )}

            {/* Side-by-side Workbench */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {/* Left Pane: Original Request kept in view */}
              <section className="lg:col-span-5 lg:sticky lg:top-[84px] space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                    <div className="text-[13px] font-semibold text-[#0F1B2D]">
                      Client request
                    </div>
                    {analyzedText && (
                      <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
                        <button
                          type="button"
                          onClick={() => setSourceMode('highlight')}
                          className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                            sourceMode === 'highlight'
                              ? 'bg-white text-[#0F1B2D] shadow-xs'
                              : 'text-slate-600 hover:text-[#0F1B2D]'
                          }`}
                        >
                          Highlighted
                        </button>
                        <button
                          type="button"
                          onClick={() => setSourceMode('edit')}
                          className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                            sourceMode === 'edit'
                              ? 'bg-white text-[#0F1B2D] shadow-xs'
                              : 'text-slate-600 hover:text-[#0F1B2D]'
                          }`}
                        >
                          Edit text
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-5 space-y-4">
                    {sourceMode === 'highlight' && analyzedText ? (
                      <SourceViewer
                        text={analyzedText}
                        items={items}
                        vagueFlags={vagueFlags}
                        source="original"
                        activeItemId={activeItemId}
                        activeFlagId={activeFlagId}
                        onSelectItem={handleSelectItemFromAnywhere}
                        onSelectFlag={handleSelectFlag}
                      />
                    ) : (
                      <div className="space-y-3">
                        <textarea
                          value={requestText}
                          onChange={(e) => {
                            setRequestText(e.target.value);
                            if (activeSampleId) setActiveSampleId(null);
                          }}
                          rows={9}
                          maxLength={12000}
                          placeholder="Paste one client email, WhatsApp message, or project note here..."
                          className="w-full resize-y rounded-lg border border-slate-200 bg-[#F9FAFB] p-3.5 text-[14px] leading-relaxed text-[#0F1B2D] placeholder:text-slate-400 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                          aria-label="Client request text"
                        />
                        <div className="flex items-center justify-between text-[12px] text-slate-400 tabular-nums">
                          <span>Treated strictly as data</span>
                          <span>{requestText.length.toLocaleString()} / 12,000</span>
                        </div>
                      </div>
                    )}

                    {/* Primary Analyze action bar */}
                    <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={isAnalyzing || requestText.trim().length < 5}
                        onClick={() => handleAnalyze('ai')}
                        className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-45 cursor-pointer"
                      >
                        {isAnalyzing && <Loader2 className="h-4 w-4 animate-spin" />}
                        {isAnalyzing
                          ? 'Analyzing...'
                          : engine === 'ai' && sourceMode === 'highlight'
                          ? 'Re-analyze with AI'
                          : 'Analyze with AI'}
                      </button>

                      <button
                        type="button"
                        disabled={isAnalyzing || requestText.trim().length < 5}
                        onClick={() => handleAnalyze('rules')}
                        className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                      >
                        Rules-only check
                      </button>
                    </div>

                    {analyzeError && (
                      <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] p-3.5 text-[13px] text-[#991B1B] space-y-2">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>{analyzeError.message}</span>
                        </div>
                        {analyzeError.canFallbackToRules && (
                          <button
                            type="button"
                            onClick={() => handleAnalyze('rules')}
                            className="rounded-md border border-[#991B1B]/30 bg-white px-3 py-1.5 text-[12px] font-medium text-[#991B1B] hover:bg-red-50 cursor-pointer"
                          >
                            Run rules-only review instead
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Vague terms index directly underneath source text */}
                {vagueFlags.filter((f) => f.source === 'original').length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex items-baseline justify-between">
                      <h2 className="text-[13px] font-semibold text-[#0F1B2D]">
                        Vague terms spotted
                      </h2>
                      <span className="text-[12px] text-slate-500 tabular-nums">
                        {vagueFlags.filter((f) => f.source === 'original').length} flagged
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {vagueFlags
                        .filter((f) => f.source === 'original')
                        .map((flag) => (
                          <button
                            key={flag.id}
                            type="button"
                            onClick={() => {
                              setSourceMode('highlight');
                              handleSelectFlag(flag);
                            }}
                            className={`w-full py-2.5 text-left transition-colors cursor-pointer ${
                              activeFlagId === flag.id ? 'text-[#9A4D05]' : 'hover:text-[#1D4ED8]'
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[13px] font-semibold">“{flag.term}”</span>
                              <span className="text-[12px] text-slate-400">Highlight</span>
                            </div>
                            <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">
                              {flag.ask}
                            </p>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {appliedReplyText && (
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-[#0F1B2D]">
                        Latest client reply applied
                      </span>
                      <button
                        type="button"
                        onClick={() => setTopView('diff')}
                        className="text-[12px] font-medium text-[#1D4ED8] hover:underline"
                      >
                        View diff
                      </button>
                    </div>
                    <p className="text-[13px] leading-relaxed text-slate-600 whitespace-pre-wrap line-clamp-4">
                      {appliedReplyText}
                    </p>
                  </div>
                )}
              </section>

              {/* Right Pane: Structured Review, Questions, Checklist, Brief Draft */}
              <section className="lg:col-span-7">
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  {/* Brief summary strip */}
                  {items.length === 0 && !isAnalyzing ? (
                    <div className="py-20 px-8 text-center space-y-3">
                      <FileText className="mx-auto h-8 w-8 text-slate-300" />
                      <h2 className="font-display text-xl font-semibold text-[#0F1B2D]">
                        Paste a client request to start
                      </h2>
                      <p className="text-[14px] text-slate-500 max-w-md mx-auto">
                        We extract what is confirmed with an exact quote, flag vague words like “modern” or “quickly”, surface missing decisions, and draft plain-language questions.
                      </p>
                    </div>
                  ) : isAnalyzing ? (
                    <div className="p-6 space-y-5 animate-pulse">
                      <div className="space-y-2">
                        <div className="h-5 w-48 rounded bg-slate-200" />
                        <div className="h-4 w-full rounded bg-slate-100" />
                      </div>
                      <div className="grid grid-cols-3 gap-4 border-y border-slate-100 py-4">
                        <div className="h-8 rounded bg-slate-100" />
                        <div className="h-8 rounded bg-slate-100" />
                        <div className="h-8 rounded bg-slate-100" />
                      </div>
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="space-y-2 py-2">
                          <div className="h-3 w-28 rounded bg-slate-100" />
                          <div className="h-4 w-56 rounded bg-slate-200" />
                          <div className="h-3 w-3/4 rounded bg-slate-100" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <div className="border-b border-slate-200 px-6 pt-5 pb-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500">
                              <span className="font-medium text-[#0F1B2D]">
                                {engine === 'ai' ? 'AI extraction + Quote Lock' : 'Rules-only review'}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {liveStats.confirmed} Confirmed
                              </span>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {liveStats.unclear} Unclear
                              </span>
                              <span className="text-slate-300" aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {liveStats.missing} Missing
                              </span>
                              {liveStats.edited > 0 && (
                                <>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span className="text-[#1D4ED8] font-medium tabular-nums">
                                    {liveStats.edited} edited
                                  </span>
                                </>
                              )}
                            </div>
                            <h2 className="font-display text-[20px] font-bold tracking-tight text-[#0F1B2D]">
                              {projectTitle}
                            </h2>
                            <p className="text-[13px] leading-relaxed text-slate-600 max-w-2xl">
                              {executiveSummary}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setTopView('diff')}
                            className="whitespace-nowrap shrink-0 text-[12px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            Paste client reply
                          </button>
                        </div>

                        {/* Sub-tabs inside Right Pane */}
                        <div className="flex flex-wrap items-center gap-6 -mb-4 border-t border-slate-100 pt-1 text-[13px] font-medium">
                          {(
                            [
                              ['items', `Scope Items`, items.length],
                              ['questions', `Questions`, questions.filter((q) => q.included).length],
                              ['checklist', `Checklist`, checklist.length],
                              ['draft', `Brief Draft`, null],
                            ] as const
                          ).map(([tab, label, count]) => {
                            const active = rightTab === tab;
                            return (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setRightTab(tab)}
                                className={`relative py-3 whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                                  active ? 'text-[#0F1B2D]' : 'text-slate-500 hover:text-[#0F1B2D]'
                                }`}
                              >
                                {label}
                                {count !== null && (
                                  <span className="ml-1.5 text-[12px] text-slate-400">
                                    {count}
                                  </span>
                                )}
                                {active && (
                                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#0F1B2D]" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-6">
                        {rightTab === 'items' && (
                          <ScopeItemsPanel
                            items={items}
                            activeItemId={activeItemId}
                            downgradedCount={quoteLockStats.downgradedCount}
                            verifiedCount={liveStats.verified}
                            onSelectItem={(id) => {
                              setActiveFlagId(null);
                              setActiveItemId(id);
                              setSourceMode('highlight');
                            }}
                            onUpdateItem={handleUpdateItem}
                            onRevertItem={handleRevertItem}
                            onAddItem={handleAddItem}
                            onDeleteItem={handleDeleteItem}
                          />
                        )}

                        {rightTab === 'questions' && (
                          <QuestionsPanel
                            questions={questions}
                            projectTitle={projectTitle}
                            onToggleQuestion={(id) =>
                              setQuestions((prev) =>
                                prev.map((q) =>
                                  q.id === id ? { ...q, included: !q.included } : q
                                )
                              )
                            }
                            onUpdateQuestion={(id, patch) =>
                              setQuestions((prev) =>
                                prev.map((q) => (q.id === id ? { ...q, ...patch } : q))
                              )
                            }
                            onAddQuestion={(q: {
                              priority: QuestionPriority;
                              category: string;
                              question: string;
                              whyItMatters: string;
                            }) =>
                              setQuestions((prev) => [
                                {
                                  id: `q-custom-${Date.now()}`,
                                  ...q,
                                  included: true,
                                  userEdited: true,
                                },
                                ...prev,
                              ])
                            }
                            onDeleteQuestion={(id) =>
                              setQuestions((prev) => prev.filter((q) => q.id !== id))
                            }
                            onJumpToItem={handleSelectItemFromAnywhere}
                          />
                        )}

                        {rightTab === 'checklist' && (
                          <ChecklistPanel
                            checklist={checklist}
                            onToggleDone={(id) =>
                              setChecklist((prev) =>
                                prev.map((c) => (c.id === id ? { ...c, done: !c.done } : c))
                              )
                            }
                            onUpdateCheck={(id, patch) =>
                              setChecklist((prev) =>
                                prev.map((c) => (c.id === id ? { ...c, ...patch } : c))
                              )
                            }
                            onAddCheck={(row) =>
                              setChecklist((prev) => [
                                ...prev,
                                {
                                  id: `chk-custom-${Date.now()}`,
                                  ...row,
                                  done: false,
                                  userEdited: true,
                                },
                              ])
                            }
                            onDeleteCheck={(id) =>
                              setChecklist((prev) => prev.filter((c) => c.id !== id))
                            }
                          />
                        )}

                        {rightTab === 'draft' && (
                          <div className="space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <span className="text-[13px] text-slate-600">
                                Edit the title or summary below. The brief updates live from your reviewed items.
                              </span>
                              <button
                                type="button"
                                onClick={handleCopyDraft}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-[#0F1B2D] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#1E293B]"
                              >
                                {draftCopied ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                {draftCopied ? 'Copied' : 'Copy Markdown'}
                              </button>
                            </div>

                            <div className="grid grid-cols-1 gap-3">
                              <label className="space-y-1">
                                <span className="text-[12px] font-medium text-slate-600">
                                  Brief title
                                </span>
                                <input
                                  type="text"
                                  value={projectTitle}
                                  onChange={(e) => {
                                    setProjectTitle(e.target.value);
                                    setSummaryEdited(true);
                                  }}
                                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[14px] font-semibold text-[#0F1B2D] focus:border-[#1D4ED8] focus:outline-none"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-[12px] font-medium text-slate-600">
                                  Executive summary
                                </span>
                                <textarea
                                  rows={2}
                                  value={executiveSummary}
                                  onChange={(e) => {
                                    setExecutiveSummary(e.target.value);
                                    setSummaryEdited(true);
                                  }}
                                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
                                />
                              </label>
                            </div>

                            <pre className="rounded-lg border border-slate-200 bg-[#F9FAFB] p-5 text-[12.5px] leading-[1.7] text-[#0F1B2D] font-mono whitespace-pre-wrap break-words max-h-[480px] overflow-y-auto workbench-scroll">
                              {draftPreview}
                            </pre>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {topView === 'diff' && (
          <ReplyDiffView
            originalText={analyzedText}
            currentItems={items}
            sampleReply={activeSample?.sampleReply}
            replyText={replyText}
            diffResult={diffResult}
            onReplyTextChange={(v) => {
              setReplyText(v);
              setDiffApplied(false);
            }}
            onRunDiff={handleRunDiff}
            onApplyDiff={handleApplyDiff}
            isLoading={isDiffing}
            error={diffError}
            applied={diffApplied}
          />
        )}

        {topView === 'export' && (
          <CopyBriefView
            projectTitle={projectTitle}
            executiveSummary={executiveSummary}
            items={items}
            vagueFlags={vagueFlags}
            checklist={checklist}
            questions={questions}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-4 text-[12px] text-slate-500">
          <span>
            BriefReady by Pulse Code · The AI proposes. Quote Lock checks. You decide.
          </span>
          <span>
            Quotes can still be misread in context — verify before quoting or sending.
          </span>
        </div>
      </footer>
    </div>
  );
}
