'use client';

/**
 * Audio replay: reads the run's transcript aloud with the browser's Web Speech API
 * (speechSynthesis). Free, no server. Speed control, because many blind users listen
 * fast, and "jump to stuck step".
 *
 * Note for screen-reader users: the replay voice and your own screen reader may talk at
 * the same time. Pause your screen reader's speech, or use the transcript list below.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReplayItem } from '../lib/transcript.ts';
import { stuckIndex, utteranceText } from '../lib/transcript.ts';

const SPEEDS = [0.75, 1, 1.5, 2, 2.5, 3] as const;

type PlayState = 'idle' | 'playing' | 'paused';

interface Props {
  /** Unique per run, used for element ids. */
  id: string;
  /** Short name of the run, like "Run 1 of 3". Keeps headings and landmarks unique. */
  runLabel: string;
  items: ReplayItem[];
}

function speechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function AudioReplay({ id, runLabel, items }: Props) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<PlayState>('idle');
  const [current, setCurrent] = useState(0);
  const [rate, setRate] = useState<number>(1.5);
  const [withCommand, setWithCommand] = useState(true);
  const [status, setStatus] = useState('');
  // Bumped on every stop/restart so old `onend` callbacks do nothing.
  const generation = useRef(0);
  const listRef = useRef<HTMLOListElement>(null);
  const stuckAt = stuckIndex(items);

  useEffect(() => {
    setSupported(speechAvailable());
    return () => {
      generation.current++;
      if (speechAvailable()) window.speechSynthesis.cancel();
    };
  }, []);

  // Keep the current step visible in the scrolling list.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [current]);

  const speakFrom = useCallback(
    (index: number) => {
      if (!speechAvailable()) return;
      const synth = window.speechSynthesis;
      const gen = ++generation.current;
      synth.cancel();
      const speakOne = (i: number): void => {
        if (gen !== generation.current) return;
        const item = items[i];
        if (!item) {
          setState('idle');
          setStatus('Replay finished.');
          return;
        }
        setCurrent(i);
        const u = new SpeechSynthesisUtterance(utteranceText(item, withCommand));
        u.rate = rate;
        u.lang = 'en';
        u.onend = () => speakOne(i + 1);
        u.onerror = (e) => {
          // "interrupted"/"canceled" happen on stop or jump; they are not real errors.
          if (e.error === 'interrupted' || e.error === 'canceled') return;
          setState('idle');
          setStatus(`Speech error: ${e.error}.`);
        };
        synth.speak(u);
      };
      setState('playing');
      setStatus(`Playing from step ${items[index]?.n ?? 1}.`);
      speakOne(index);
    },
    [items, rate, withCommand],
  );

  const pause = () => {
    window.speechSynthesis.pause();
    setState('paused');
    setStatus('Paused.');
  };
  const resume = () => {
    window.speechSynthesis.resume();
    setState('playing');
    setStatus('Playing.');
  };
  const stop = () => {
    generation.current++;
    window.speechSynthesis.cancel();
    setState('idle');
    setStatus('Stopped.');
  };
  const go = (index: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    setCurrent(clamped);
    if (state === 'idle') {
      setStatus(`Step ${items[clamped]?.n ?? 1} selected. Press Play to listen.`);
    } else {
      speakFrom(clamped);
    }
  };

  if (items.length === 0) return <p>This run has no steps to replay.</p>;

  const speedId = `${id}-speed`;
  const commandId = `${id}-with-command`;

  return (
    <section aria-labelledby={`${id}-heading`}>
      <h4 id={`${id}-heading`}>{runLabel}: transcript and audio replay</h4>
      {supported === false && (
        <p className="notice">
          Your browser does not support speech output (Web Speech API). You can still read the
          transcript below.
        </p>
      )}
      {supported && (
        <>
          <p className="muted">
            If you use a screen reader, its voice and the replay voice may talk at the same time.
          </p>
          <div
            className="replay-controls"
            role="group"
            aria-label={`${runLabel}: audio replay controls`}
          >
            {state === 'playing' ? (
              <button type="button" onClick={pause}>
                Pause
              </button>
            ) : state === 'paused' ? (
              <button type="button" onClick={resume}>
                Resume
              </button>
            ) : (
              <button type="button" onClick={() => speakFrom(current)}>
                Play
              </button>
            )}
            <button type="button" onClick={stop} disabled={state === 'idle'}>
              Stop
            </button>
            <button type="button" onClick={() => go(current - 1)} disabled={current === 0}>
              Previous step
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              disabled={current >= items.length - 1}
            >
              Next step
            </button>
            {stuckAt >= 0 && (
              <button type="button" onClick={() => go(stuckAt)}>
                Jump to stuck step ({items[stuckAt]?.n})
              </button>
            )}
            <span>
              <label htmlFor={speedId}>Speed </label>
              <select
                id={speedId}
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                disabled={state !== 'idle'}
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}x
                  </option>
                ))}
              </select>
            </span>
            <span>
              <input
                id={commandId}
                type="checkbox"
                checked={withCommand}
                onChange={(e) => setWithCommand(e.target.checked)}
                disabled={state !== 'idle'}
              />{' '}
              <label htmlFor={commandId}>Read the commands too</label>
            </span>
          </div>
          <p role="status" aria-live="polite" className="muted">
            {status}
          </p>
        </>
      )}
      <ol
        className="transcript"
        ref={listRef}
        aria-label={`${runLabel}: step-by-step transcript`}
        tabIndex={0}
      >
        {items.map((item, i) => (
          <li
            key={item.n}
            data-index={i}
            className={item.stuck ? 'stuck' : undefined}
            aria-current={supported && i === current && state !== 'idle' ? 'step' : undefined}
          >
            <span className="step-no">Step {item.n}</span>
            <span>{item.command}</span>
            {item.stuck && <strong> (stuck here)</strong>}
            {item.spoken.length > 0 || item.event ? (
              <ul className="heard" aria-label={`Heard at step ${item.n}`}>
                {item.spoken.map((line, j) => (
                  <li key={j} className="mono">
                    {line}
                  </li>
                ))}
                {item.event && <li className="muted">({item.event})</li>}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
