import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listCommands, showCommand } from '@/help/commands';
import { renderHelpMarkdown } from '@/help/renderHelpMarkdown';
import { searchHelp } from '@/help/search';
import { requestTour } from '@/help/tour';
import { TUTORIALS, requestTutorial, tutorialOfTopic, tutorialsAvailable } from '@/help/tutorial';
import { TUTORIAL_LANGUAGES, tutorialText } from '@/help/tutorialTexts';
import { renderInline } from '@/components/welcome/renderMarkdown';
import { useAppStore } from '@/state/appStore';
import { loadHelpContent, loadedHelpContent } from '@/help/preload';
import { getHostRoot } from '@/lib/hostRoot';
import { HELP_SECTIONS } from '@/help/sections';
import type { HelpTopic } from '@/help/types';
import { TUTORIALS_TOPIC, type HelpRequest } from '@/help/helpNavigation';
import { findHelpTarget } from '@/help/columnHelp';
import './HelpPanel.css';

/** Not a topic: the page that lists the exercises. */
const EXERCISES = TUTORIALS_TOPIC;

interface HelpPanelProps {
  /** Topic to open on; changes while the panel is open switch to that topic. */
  topicId?: string;
  /** Where to jump in that topic (a column's heading and row); a new object jumps again. */
  place?: HelpRequest;
  /** Close the File menu (used before pointing at a button in the app). */
  onClose: () => void;
  /** Shown without the File menu around it (help asked from a dialog): the page brings its own close button. */
  standalone?: boolean;
}

/** File → Help: search on top, contents on the left, the chosen topic on the right. */
export default function HelpPanel({ topicId, place, onClose, standalone }: HelpPanelProps) {
  const { t, i18n } = useTranslation('help');
  const language = (i18n.language || 'en').split('-')[0];

  // The topic texts sit in their own chunk. The app fetches them ahead of time
  // (see help/preload), so they are usually here already; else wait for them.
  const [content, setContent] = useState(loadedHelpContent);
  useEffect(() => {
    if (content) return;
    let alive = true;
    loadHelpContent().then((module) => { if (alive) setContent(module); }, () => { /* no texts: the page stays empty */ });
    return () => { alive = false; };
  }, [content]);

  const topics = useMemo<HelpTopic[]>(() => content?.getTopics(language) ?? [], [content, language]);
  const [activeId, setActiveId] = useState<string | undefined>(topicId);
  const [query, setQuery] = useState('');
  const articleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!topicId) return;
    setActiveId(topicId);
    setQuery('');
  }, [topicId]);

  // An exercise works with the ribbon behind the help: not offered over a dialog or where there is no ribbon (phone layout).
  const exercises = !standalone && tutorialsAvailable();
  const showExercises = exercises && activeId === EXERCISES;
  const exercisesDone = useAppStore((s) => s.settings.tutorialsDone) ?? [];
  const exerciseLang = TUTORIAL_LANGUAGES.includes(language) ? language : 'en';
  const startExercise = (id: string) => { onClose(); requestTutorial(id); };

  const active = showExercises ? undefined : topics.find((topic) => topic.id === activeId) ?? topics[0];
  const offered = exercises ? tutorialOfTopic(active?.id) : undefined;
  useEffect(() => { articleRef.current?.scrollTo?.({ top: 0 }); }, [active?.id, showExercises, query]);

  // "Uitleg over deze kolom": spring naar de rij of het kopje en laat het even oplichten.
  useEffect(() => {
    if (!place || (place.section == null && !place.term) || !active || active.id !== place.topicId) return;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      const article = articleRef.current;
      const target = article ? findHelpTarget(article, place.section, place.term) : null;
      if (!target) return;
      target.scrollIntoView?.({ block: 'center' });
      target.classList.add('help-target');
      timer = window.setTimeout(() => target.classList.remove('help-target'), 2400);
    });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [place, active]);

  const openTopic = (id: string) => { setActiveId(id); setQuery(''); };

  const searching = query.trim() !== '';
  // Built once per search session, not per keystroke. The language is a
  // dependency because the button labels are translated.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const commands = useMemo(() => (searching ? listCommands() : []), [searching, language]);
  const results = useMemo(
    () => (searching ? searchHelp(query, topics, commands) : []),
    [searching, query, topics, commands],
  );
  const commandResults = results.flatMap((r) => (r.kind === 'command' ? [r.command] : []));
  const topicResults = results.flatMap((r) => (r.kind === 'topic' ? [r] : []));

  return (
    <div className="help-panel">
      <div className="help-header">
        <h2 className="help-title">{t('title')}</h2>
        <div className="help-search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchLabel')}
            autoFocus
          />
        </div>
        {/* The tour walks along the ribbon; not offered over a dialog or where there is no ribbon (phone layout). */}
        {!standalone && !!getHostRoot().querySelector('.ribbon-tabs') && (
          <button type="button" className="help-tour-start" onClick={() => { onClose(); requestTour(); }}>
            {t('tourStart')}
          </button>
        )}
        {standalone && (
          <button type="button" className="help-close" aria-label={t('close', { ns: 'common' })} title={t('close', { ns: 'common' })} onClick={onClose}>
            &times;
          </button>
        )}
      </div>

      <div className="help-body">
        <nav className="help-nav" aria-label={t('contents')}>
          {exercises && (
            <div className="help-nav-section">
              <div className="help-nav-heading">{t('tutorialsHeading')}</div>
              <button
                type="button"
                className={`help-nav-item${!searching && showExercises ? ' active' : ''}`}
                aria-current={!searching && showExercises ? 'page' : undefined}
                onClick={() => openTopic(EXERCISES)}
              >
                {t('tutorialsTitle')}
              </button>
            </div>
          )}
          {HELP_SECTIONS.map((section) => {
            const inSection = topics.filter((topic) => topic.section === section);
            if (!inSection.length) return null;
            return (
              <div key={section} className="help-nav-section">
                <div className="help-nav-heading">{t(`sections.${section}`)}</div>
                {inSection.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    className={`help-nav-item${!searching && topic.id === active?.id ? ' active' : ''}`}
                    aria-current={!searching && topic.id === active?.id ? 'page' : undefined}
                    onClick={() => openTopic(topic.id)}
                  >
                    {topic.title}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        <div className="help-article" ref={articleRef}>
          {!content ? (
            <p className="help-muted">{t('loading')}</p>
          ) : searching ? (
            <div className="help-results" aria-live="polite">
              {results.length === 0 && (
                <>
                  <p>{t('results.none', { query: query.trim() })}</p>
                  <p className="help-muted">{t('results.noneHint')}</p>
                </>
              )}
              {commandResults.length > 0 && (
                <>
                  <div className="help-results-heading">{t('results.commands')}</div>
                  {commandResults.map((command) => (
                    <button
                      key={command.id}
                      type="button"
                      className="help-result"
                      title={t('showButtonTitle')}
                      onClick={() => { onClose(); showCommand(command.id); }}
                    >
                      <span className="help-result-title">{command.label}</span>
                      <span className="help-result-meta">
                        {command.location}{command.shortcut ? ` · ${command.shortcut}` : ''}
                      </span>
                      <span className="help-result-action">{t('showButton')}</span>
                    </button>
                  ))}
                </>
              )}
              {topicResults.length > 0 && (
                <>
                  <div className="help-results-heading">{t('results.topics')}</div>
                  {topicResults.map(({ topic, snippet }) => (
                    <button key={topic.id} type="button" className="help-result" onClick={() => openTopic(topic.id)}>
                      <span className="help-result-title">{topic.title}</span>
                      <span className="help-result-meta">{t(`sections.${topic.section}`)}</span>
                      {snippet && <span className="help-result-snippet">{snippet}</span>}
                    </button>
                  ))}
                </>
              )}
            </div>
          ) : showExercises ? (
            <article>
              <h2 className="help-article-title">{t('tutorialsTitle')}</h2>
              <p>{renderInline(t('tutorialsIntro', { show: `**${t('tutorialShow')}**` }))}</p>
              <ul className="help-exercises">
                {TUTORIALS.map((tutorial) => {
                  const words = tutorialText(tutorial.id, language);
                  const done = exercisesDone.includes(tutorial.id);
                  return (
                    <li key={tutorial.id} className="help-exercise">
                      <div className="help-exercise-text">
                        <div className="help-exercise-title" lang={exerciseLang}>{words?.title}</div>
                        <div className="help-exercise-summary" lang={exerciseLang}>{words?.summary}</div>
                        <div className="help-exercise-meta">
                          {t('tutorialMinutes', { n: tutorial.minutes })}{done ? ` · ✓ ${t('tutorialCompleted')}` : ''}
                        </div>
                      </div>
                      <button type="button" className="help-exercise-start" onClick={() => startExercise(tutorial.id)}>
                        {done ? t('tutorialAgain') : t('tutorialStart')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </article>
          ) : active ? (
            <article lang={active.lang}>
              {active.lang !== language && <p className="help-note" role="note">{t('englishOnly')}</p>}
              <h2 className="help-article-title">{active.title}</h2>
              {offered && (
                <div className="help-exercise-offer" lang={language}>
                  <span>{t('tutorialOffer', { n: offered.minutes })}</span>
                  <button type="button" className="help-exercise-start" onClick={() => startExercise(offered.id)}>
                    {t('tutorialOfferStart')}
                  </button>
                </div>
              )}
              {renderHelpMarkdown(active.body, openTopic)}
            </article>
          ) : null}
        </div>
      </div>
    </div>
  );
}
