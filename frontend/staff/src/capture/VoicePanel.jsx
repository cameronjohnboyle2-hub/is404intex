// IS 403: Optional React voice assist boundary; manual entry works when provider approval or CSP support is absent.
import React, { useEffect, useRef, useState } from 'react';
import { captureApi } from './api.js';

const MAX_RECORD_MS = 20000;
const MAX_AUDIO_BYTES = 102400; // 100 KiB
const UPLOAD_TIMEOUT_MS = 10000;

function pickSupportedMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return null;
  }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm'];
  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  for (const type of candidates) {
    if (window.MediaRecorder.isTypeSupported(type)) return type;
  }
  return null;
}

function formatFieldValue(field, value) {
  if (value === undefined || value === null || value === '') return '—';
  if (!field) return String(value);
  if (field.type === 'boolean') {
    return value === true ? 'Yes' : value === false ? 'No' : String(value);
  }
  if (field.type === 'choice') {
    const opt = (field.options || []).find((o) => o.id === value);
    return opt ? opt.label : String(value);
  }
  if (field.type === 'number' && field.unit) {
    return `${value} ${field.unit}`;
  }
  return String(value);
}

function hasManualValue(value) {
  return value !== undefined && value !== null && value !== '';
}

export function VoicePanel({
  formVersion,
  isOnline,
  voiceStatus,
  currentAnswers = {},
  onApplySuggestion,
  onInvalidateVoice,
}) {
  const [phase, setPhase] = useState('idle'); // idle | recording | uploading | ready | error
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioUrl, setAudioUrl] = useState(null);
  const [transcript, setTranscript] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsStale, setSuggestionsStale] = useState(false);
  const [appliedFieldIds, setAppliedFieldIds] = useState(() => new Set());
  const [errorMsg, setErrorMsg] = useState('');
  const [reextracting, setReextracting] = useState(false);

  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const bytesRef = useRef(0);
  const stopTimerRef = useRef(null);
  const tickTimerRef = useRef(null);
  const cancelledRef = useRef(false);
  const audioUrlRef = useRef(null);
  const mountedRef = useRef(true);

  const supportedMimeType = pickSupportedMimeType();
  const hasMediaDevices = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const canRecord = Boolean(supportedMimeType && hasMediaDevices);

  const revokeAudioUrl = () => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (mountedRef.current) setAudioUrl(null);
  };

  const replaceAudioUrl = (nextUrl) => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    audioUrlRef.current = nextUrl;
    if (mountedRef.current) setAudioUrl(nextUrl);
  };

  const stopMicAndTimers = () => {
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try { track.stop(); } catch { /* ignore */ }
      }
      streamRef.current = null;
    }
  };

  const cancelInFlightRequest = () => {
    requestSeqRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  };

  const clearClipState = ({ notifyParent = true } = {}) => {
    cancelledRef.current = true;
    cancelInFlightRequest();
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    recorderRef.current = null;
    stopMicAndTimers();
    revokeAudioUrl();
    chunksRef.current = [];
    bytesRef.current = 0;
    if (mountedRef.current) {
      setPhase('idle');
      setElapsedSec(0);
      setTranscript('');
      setSuggestions([]);
      setSuggestionsStale(false);
      setAppliedFieldIds(new Set());
      setErrorMsg('');
      setReextracting(false);
    }
    if (notifyParent) onInvalidateVoice?.();
  };

  // Cleanup on unmount and whenever the selected form version changes
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        cancelledRef.current = true;
        try { recorderRef.current.stop(); } catch { /* ignore */ }
      }
      stopMicAndTimers();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    clearClipState({ notifyParent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formVersion?.versionId]);

  if (!isOnline || !voiceStatus?.enabled) {
    return null;
  }

  const uploadAudioClip = async (blob) => {
    if (!formVersion?.versionId) return;
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, UPLOAD_TIMEOUT_MS);

    setPhase('uploading');
    setErrorMsg('');

    try {
      const result = await captureApi.transcribeClip(formVersion.versionId, blob, {
        signal: controller.signal,
      });
      if (seq !== requestSeqRef.current || !mountedRef.current) return;
      setTranscript(result?.transcript || '');
      setSuggestions(Array.isArray(result?.suggestions) ? result.suggestions : []);
      setSuggestionsStale(false);
      setAppliedFieldIds(new Set());
      setPhase('ready');
    } catch (error) {
      if (seq !== requestSeqRef.current || !mountedRef.current) return;
      if (error?.name === 'AbortError') {
        if (timedOut) {
          setPhase('error');
          setErrorMsg('Voice upload timed out after 10 seconds. Replay your clip or continue by hand.');
        }
        return;
      }
      setPhase('error');
      setErrorMsg(error?.message || 'Could not process voice clip. Continue by hand below.');
    } finally {
      clearTimeout(timeoutId);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const startRecording = async () => {
    if (!canRecord || phase === 'recording' || phase === 'uploading') return;
    clearClipState({ notifyParent: false });
    cancelledRef.current = false;
    setErrorMsg('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      bytesRef.current = 0;

      const recorder = new window.MediaRecorder(stream, {
        mimeType: supportedMimeType,
        audioBitsPerSecond: 24000,
      });
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (!event.data || event.data.size === 0) return;
        chunksRef.current.push(event.data);
        bytesRef.current += event.data.size;
        if (bytesRef.current >= MAX_AUDIO_BYTES && recorder.state === 'recording') {
          try { recorder.stop(); } catch { /* ignore */ }
        }
      };

      recorder.onstop = () => {
        stopMicAndTimers();
        recorderRef.current = null;
        if (cancelledRef.current || !mountedRef.current) return;

        const blob = new Blob(chunksRef.current, { type: supportedMimeType });
        chunksRef.current = [];
        if (blob.size === 0) {
          setPhase('error');
          setErrorMsg('No audio was captured. Try recording again or continue by hand.');
          return;
        }
        if (blob.size > MAX_AUDIO_BYTES) {
          setPhase('error');
          setErrorMsg('Recording exceeded the 100 KiB limit (20 seconds max). Record a shorter clip or continue by hand.');
          return;
        }
        const url = URL.createObjectURL(blob);
        replaceAudioUrl(url);
        uploadAudioClip(blob);
      };

      recorder.onerror = () => {
        stopMicAndTimers();
        recorderRef.current = null;
        if (mountedRef.current) {
          setPhase('error');
          setErrorMsg('Microphone recording stopped unexpectedly. Continue by hand below.');
        }
      };

      setPhase('recording');
      setElapsedSec(0);
      recorder.start(500);

      const startedAt = Date.now();
      tickTimerRef.current = setInterval(() => {
        if (!mountedRef.current) return;
        setElapsedSec(Math.min(20, Math.floor((Date.now() - startedAt) / 1000)));
      }, 250);

      stopTimerRef.current = setTimeout(() => {
        if (recorder.state === 'recording') {
          try { recorder.stop(); } catch { /* ignore */ }
        }
      }, MAX_RECORD_MS);
    } catch (error) {
      stopMicAndTimers();
      setPhase('error');
      setErrorMsg(error?.message || 'Microphone access was denied. Fill out the fields below by hand.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
  };

  const handleContinueByHand = () => {
    clearClipState({ notifyParent: true });
  };

  const handleTranscriptChange = (nextText) => {
    setTranscript(nextText);
    if (suggestions.length > 0 || !suggestionsStale) {
      setSuggestionsStale(true);
      setSuggestions([]);
      setAppliedFieldIds(new Set());
      onInvalidateVoice?.();
    }
  };

  const handleReextract = async () => {
    if (!formVersion?.versionId || !transcript.trim() || reextracting) return;
    requestSeqRef.current += 1;
    const seq = requestSeqRef.current;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, UPLOAD_TIMEOUT_MS);

    setReextracting(true);
    setErrorMsg('');

    try {
      const result = await captureApi.reextractTranscript(
        formVersion.versionId,
        transcript.trim(),
        controller.signal,
      );
      if (seq !== requestSeqRef.current || !mountedRef.current) return;
      setSuggestions(Array.isArray(result?.suggestions) ? result.suggestions : []);
      setSuggestionsStale(false);
      setAppliedFieldIds(new Set());
      setPhase('ready');
    } catch (error) {
      if (seq !== requestSeqRef.current || !mountedRef.current) return;
      if (error?.name === 'AbortError') {
        if (timedOut) {
          setErrorMsg('Suggestion extraction timed out after 10 seconds. Fill in answers by hand.');
        }
        return;
      }
      setErrorMsg(error?.message || 'Could not extract suggestions from the edited transcript.');
    } finally {
      clearTimeout(timeoutId);
      if (mountedRef.current) setReextracting(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleApplySuggestion = (suggestion) => {
    onApplySuggestion?.(suggestion.fieldId, suggestion.value);
    setAppliedFieldIds((prev) => {
      const next = new Set(prev);
      next.add(suggestion.fieldId);
      return next;
    });
    // Discard memory audio once worker accepts a suggestion if no unapplied suggestions remain,
    // or keep until explicitly cleared/confirmed; revoking immediately when only 1 or all accepted.
    if (suggestions.length <= 1 || appliedFieldIds.size + 1 >= suggestions.length) {
      revokeAudioUrl();
    }
  };

  const fieldsById = new Map((formVersion?.fields || []).map((f) => [f.id, f]));

  return (
    <section className="panel" aria-label="Voice entry helper" style={{ marginBottom: 14, padding: 14 }}>
      <div className="panel-heading" style={{ alignItems: 'center', marginBottom: 8 }}>
        <div>
          <h2 style={{ fontSize: 13 }}>Speak to suggest answers</h2>
          <p style={{ marginTop: 4 }}>
            Audio uploads when you stop to suggest answers in Pijin/English; audio is discarded as soon as you accept, clear, or confirm.
          </p>
        </div>
        {voiceStatus.simulated && (
          <span className="tag tag-private" style={{ whiteSpace: 'normal', textAlign: 'right' }}>
            Local fixture simulation — scripted transcript/suggestions
          </span>
        )}
      </div>

      {!canRecord && (
        <div className="inline-alert" role="status">
          Voice recording is unavailable in this browser. Fill out the form fields below by hand.
        </div>
      )}

      {canRecord && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }}>
          {phase !== 'recording' ? (
            <button
              type="button"
              className="field-button primary"
              style={{ minHeight: 44, padding: '10px 14px', fontSize: 12 }}
              disabled={phase === 'uploading' || reextracting}
              onClick={startRecording}
            >
              {audioUrl || transcript ? 'Record new clip (max 20s)' : 'Start voice note (max 20s)'}
            </button>
          ) : (
            <button
              type="button"
              className="button button-danger"
              style={{ minHeight: 44, padding: '10px 16px', fontSize: 12 }}
              onClick={stopRecording}
            >
              Stop &amp; suggest ({elapsedSec}s / 20s)
            </button>
          )}

          {(phase === 'recording' || phase === 'uploading' || Boolean(audioUrl) || Boolean(transcript)) && (
            <button
              type="button"
              className="field-button secondary"
              style={{ minHeight: 44, padding: '10px 14px', fontSize: 12 }}
              onClick={handleContinueByHand}
            >
              Continue by hand
            </button>
          )}

          {(Boolean(audioUrl) || Boolean(transcript) || suggestions.length > 0) && (
            <button
              type="button"
              className="button button-danger-quiet"
              style={{ minHeight: 44, padding: '10px 14px', fontSize: 12 }}
              onClick={() => clearClipState({ notifyParent: true })}
            >
              Discard clip
            </button>
          )}
        </div>
      )}

      <div aria-live="polite" style={{ marginTop: 8 }}>
        {phase === 'recording' && (
          <p className="muted" style={{ margin: '4px 0', color: '#a84f3c', fontWeight: 700 }}>
            Recording mono audio… {elapsedSec}s of 20s maximum. Tap Stop when finished.
          </p>
        )}
        {phase === 'uploading' && (
          <p className="muted" style={{ margin: '4px 0' }}>
            Uploading clip and extracting suggestions (up to 10s)…
          </p>
        )}
      </div>

      {errorMsg && (
        <div className="inline-alert alert-warn" role="alert" style={{ marginTop: 8 }}>
          {errorMsg}
        </div>
      )}

      {audioUrl && (
        <div style={{ marginTop: 10 }}>
          <p className="muted" style={{ margin: '0 0 4px' }}>Local clip replay (stored in memory only):</p>
          <audio controls src={audioUrl} style={{ width: '100%', maxWidth: '100%' }} />
        </div>
      )}

      {(phase === 'ready' || Boolean(transcript)) && (
        <div style={{ marginTop: 12 }}>
          <label className="field-label" htmlFor="voice-transcript-edit">
            Transcript (editable)
            <textarea
              id="voice-transcript-edit"
              rows={3}
              value={transcript}
              onChange={(e) => handleTranscriptChange(e.target.value)}
              placeholder="Edit transcript if any words were misheard…"
              style={{ minHeight: 72, fontSize: 13 }}
            />
          </label>

          {suggestionsStale && (
            <div className="inline-alert alert-warn" style={{ marginBottom: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Transcript edited — prior suggestions were cleared.</span>
              <button
                type="button"
                className="field-button primary"
                style={{ minHeight: 44, fontSize: 12 }}
                disabled={!transcript.trim() || reextracting}
                onClick={handleReextract}
              >
                {reextracting ? 'Extracting…' : 'Extract suggestions again'}
              </button>
            </div>
          )}

          {suggestions.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              {suggestions.map((item) => {
                const field = fieldsById.get(item.fieldId);
                const curVal = currentAnswers?.[item.fieldId];
                const differs = hasManualValue(curVal) && String(curVal) !== String(item.value);
                const applied = appliedFieldIds.has(item.fieldId);
                return (
                  <div
                    key={item.fieldId}
                    className="saved-work-card"
                    style={{ marginBottom: 0, background: '#f8faf7' }}
                  >
                    <div className="saved-card-top">
                      <strong style={{ fontSize: 12 }}>{field?.label || item.fieldId}</strong>
                      <span className="tag tag-private">Suggested</span>
                    </div>
                    <p style={{ margin: '4px 0', fontSize: 13, color: '#203b35', fontWeight: 700 }}>
                      {formatFieldValue(field, item.value)}
                    </p>
                    {item.evidenceText && (
                      <p style={{ margin: '4px 0', fontSize: 11, color: '#546b60', fontStyle: 'italic' }}>
                        “{item.evidenceText}”
                      </p>
                    )}
                    {differs && (
                      <p className="error-note" style={{ margin: '6px 0', fontSize: 11 }}>
                        Current manual value: <strong>{formatFieldValue(field, curVal)}</strong> — applying will replace it.
                      </p>
                    )}
                    <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                      <button
                        type="button"
                        className={applied ? 'field-button secondary' : 'field-button primary'}
                        style={{ minHeight: 44, padding: '8px 14px', fontSize: 12 }}
                        onClick={() => handleApplySuggestion(item)}
                      >
                        {applied ? 'Applied (tap to re-apply)' : differs ? 'Replace with suggestion' : 'Apply'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!suggestionsStale && phase === 'ready' && suggestions.length === 0 && (
            <p className="muted" style={{ marginTop: 6 }}>
              No field answers were confidently matched from this clip. Edit the transcript or fill out the form below.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
