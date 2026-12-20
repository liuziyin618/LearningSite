import { matchesSpeechAccent, type Accent, type pronunciationPlan } from './word-pronunciation';
import { prepareRecording, recordingPlaying, discardRecording, sentenceVoices, speechChunks } from './speech-preparation';

export type PlaybackState = 'idle'|'loading'|'playing'|'error';
let requestId=0, activeAudio:HTMLAudioElement|undefined, activeUtterance:SpeechSynthesisUtterance|undefined;
let cleanup:(()=>void)|undefined, status:((state:PlaybackState)=>void)|undefined;
const warmedEngines=new WeakSet<SpeechSynthesis>();
export function warmSpeechVoices() {
  const synth=window.speechSynthesis;if(!synth||warmedEngines.has(synth))return;
  try{synth.getVoices();warmedEngines.add(synth);}catch{/* Never block a click on voice enumeration. */}
}
function detachUtterance() {
  if (activeUtterance) {
    activeUtterance.onstart = activeUtterance.onboundary = activeUtterance.onend = activeUtterance.onerror = null;
    activeUtterance = undefined;
  }
}
function stopCurrent() {
  const synth=window.speechSynthesis;
  const hasSpeech=Boolean(activeUtterance||synth?.speaking||synth?.pending);
  cleanup?.();cleanup=undefined;
  if(activeAudio){activeAudio.onerror=activeAudio.onended=activeAudio.onplaying=null;activeAudio.pause();activeAudio=undefined;}
  detachUtterance();
  recordingPlaying();status?.('idle');status=undefined;
  // Cancel only real speech/queued work, not an already idle engine on every click.
  if(hasSpeech)synth?.cancel();
}
export function stopPronunciation(request:number) {
  if(request===requestId){++requestId;try{stopCurrent();}catch{/* Navigation must remain usable. */}}
}
const retryDelay = 150;
const onlineVoiceStartBudget = 650;
const localBackupStartBudget = 3000;
const defaultStartBudget = 6500;
const voiceListWait = 450;
type SpeechFailure = SpeechSynthesisErrorCode | "start-timeout" | "end-timeout";

function speechFailureMessage(reason: SpeechFailure) {
  switch (reason) {
    case "audio-busy":
    case "audio-hardware": return "Chrome 无法使用音频输出设备，请检查当前扬声器或耳机后重试";
    case "not-allowed": return "Chrome 阻止了语音播放，请检查此网站的声音权限，再点发音按钮";
    case "synthesis-unavailable":
    case "voice-unavailable":
    case "language-unavailable": return "Chrome 暂未找到可用的英语语音，请检查系统英语语音设置后重试";
    case "network": return "Chrome 英语语音服务连接失败，请检查网络后重试";
    case "interrupted":
    case "canceled":
    case "end-timeout": return "Chrome 朗读中断，请点击发音按钮重试";
    default: return "Chrome 朗读未能启动，请点击发音按钮重试";
  }
}

function availableSpeechVoices(synth: SpeechSynthesis) {
  try { return synth.getVoices(); } catch { return []; }
}

function voiceKey(voice: SpeechSynthesisVoice) {
  return voice.voiceURI || JSON.stringify([voice.name, voice.lang, voice.localService]);
}

export function playPronunciation(plan:ReturnType<typeof pronunciationPlan>,accent:Accent,onError:(message:string)=>void,options:{sentence?:boolean;onState?:(state:PlaybackState)=>void}={}) {
  const request=++requestId;let finished=false;
  const fail=(message:string)=>{if(request===requestId&&!finished){finished=true;cleanup?.();cleanup=undefined;status?.('error');onError(message);}};
  try{
    stopCurrent();status=options.onState;status?.('loading');
    if(plan.kind==='unavailable'){fail(plan.message);return request;}
    if(plan.kind==='recording'){
      const audio=prepareRecording(plan.source)!;activeAudio=audio;recordingPlaying(audio);let reported=false;
      const failed=()=>{if(request!==requestId||finished||reported)return;reported=true;audio.onerror=audio.onplaying=audio.onended=null;audio.pause();discardRecording(plan.source);fail('发音录音暂时无法播放：加载失败或超时，请重试；词典站连接较慢时可稍后再试');};
      const timeout=window.setTimeout(failed,12000);cleanup=()=>window.clearTimeout(timeout);
      audio.onplaying=()=>{if(request===requestId&&!finished&&!reported){cleanup?.();cleanup=undefined;status?.('playing');}};
      audio.onerror=failed;audio.onended=()=>{if(request===requestId&&!finished&&!reported){cleanup?.();cleanup=undefined;activeAudio=undefined;recordingPlaying();finished=true;status?.('idle');}};
      try{audio.currentTime=0;}catch{/* An unbuffered recording can still start. */}
      // Keep play inside the click handler to preserve user activation.
      void audio.play().catch(failed);return request;
    }
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== "function") {
      fail("当前浏览器不支持语音朗读，请使用新版 Chrome");
      return request;
    }
    const synth = window.speechSynthesis;
    const chunks = speechChunks(plan.text);
    if (!chunks.length) { fail("没有可朗读的英文内容"); return request; }

    let startTimer: number | undefined;
    let endTimer: number | undefined;
    let nextTimer: number | undefined;
    const language = accent === "UK" ? "en-GB" : "en-US";
    const accentOnly = !options.sentence;
    const getPlaybackVoices = () => {
      const english = sentenceVoices(availableSpeechVoices(synth), accent);
      return accentOnly ? english.filter(candidate => matchesSpeechAccent(candidate.lang, accent)) : english;
    };
    const missingAccent = `Chrome 暂无可用的${accent === "UK" ? "英式" : "美式"}英语语音，请检查系统语音设置后重试`;
    let voices = getPlaybackVoices();
    let voice = voices.at(0);
    let index = 0;
    let attempt = 0;
    let retried = false;
    let deferredOnlineVoice: SpeechSynthesisVoice | undefined;
    let allowSlowOnlineStart = false;
    const clearTimers = () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
      window.clearTimeout(nextTimer);
      startTimer = endTimer = nextTimer = undefined;
    };
    cleanup = clearTimers;

    const live = (token: number) => request === requestId && !finished && token === attempt;

    function speakChunk() {
      if (request !== requestId || finished) return;
      clearTimers();
      const token = ++attempt;
      const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
      let started = false;
      activeUtterance = utterance;
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang.replaceAll("_", "-") ?? language;
      utterance.rate = .85;
      const tryLocalQuickly = !retried && !allowSlowOnlineStart && voice?.localService === false
        && voices.some(candidate => candidate.localService);

      function failed(reason: SpeechFailure) {
        if (!live(token)) return;
        const retryToken = ++attempt;
        detachUtterance();
        clearTimers();
        const retry = !started && (!retried || deferredOnlineVoice !== undefined)
          && reason !== "not-allowed" && reason !== "audio-hardware";
        // Only flush the queue when Chrome may still have work from this attempt.
        if (synth.speaking || synth.pending || reason === "start-timeout" || reason === "end-timeout") synth.cancel();
        if (!retry) { fail(speechFailureMessage(reason)); return; }
        retried = true;
        const failedVoice = voice && voiceKey(voice);
        const onlineRetry = deferredOnlineVoice;
        const deferredAtDeadline = tryLocalQuickly && reason === "start-timeout" ? voice : undefined;
        deferredOnlineVoice = undefined;
        // Wait for Chrome to process cancellation before queuing the replacement.
        nextTimer = window.setTimeout(() => {
          if (!live(retryToken)) return;
          const freshVoices = getPlaybackVoices();
          const alternate = freshVoices.find(candidate => voiceKey(candidate) !== failedVoice);
          const postponed = onlineRetry ?? deferredAtDeadline;
          voice = alternate;
          if (deferredAtDeadline && alternate?.localService) {
            deferredOnlineVoice = deferredAtDeadline;
          } else if (postponed) {
            // A short timeout only postpones the online voice. Give it the full window if the local backup cannot start.
            voice = freshVoices.find(candidate => voiceKey(candidate) === voiceKey(postponed)) ?? alternate;
            allowSlowOnlineStart = true;
          }
          if (accentOnly && !voice) { fail(speechFailureMessage(reason)); return; }
          speakChunk();
        }, retryDelay);
      }

      function began() {
        if (!live(token) || started) return;
        started = true;
        deferredOnlineVoice = undefined;
        window.clearTimeout(startTimer);
        status?.("playing");
        endTimer = window.setTimeout(() => failed("end-timeout"), 45000);
      }

      utterance.onstart = began;
      utterance.onboundary = began;
      utterance.onend = () => {
        if (!live(token)) return;
        clearTimers();
        detachUtterance();
        attempt++;
        retried = false;
        deferredOnlineVoice = undefined;
        if (++index < chunks.length) nextTimer = window.setTimeout(speakChunk, 0);
        else {
          finished = true;
          cleanup = undefined;
          status?.("idle");
        }
      };
      utterance.onerror = event => failed(event?.error ?? "synthesis-failed");
      // Shorten the wait only when an installed voice eligible for this request can take over.
      const startBudget = tryLocalQuickly ? onlineVoiceStartBudget
        : deferredOnlineVoice ? localBackupStartBudget : defaultStartBudget;
      startTimer = window.setTimeout(() => failed("start-timeout"), startBudget);
      try {
        if (synth.paused) synth.resume();
        synth.speak(utterance);
      } catch {
        failed("synthesis-failed");
      }
    }

    if (accentOnly && !voice) {
      // Chrome may populate its voice list after the first click; never hand an accent button to the default voice.
      const checkVoices = () => {
        if (request !== requestId || finished || voice) return;
        voices = getPlaybackVoices();
        voice = voices.at(0);
        if (!voice) return;
        cleanup?.();
        cleanup = clearTimers;
        speakChunk();
      };
      cleanup = () => {
        synth.removeEventListener("voiceschanged", checkVoices);
        clearTimers();
      };
      synth.addEventListener("voiceschanged", checkVoices);
      nextTimer = window.setTimeout(() => { checkVoices(); if (!voice) fail(missingAccent); }, voiceListWait);
    } else {
      speakChunk();
    }
  }catch{fail('Chrome语音暂不可用，请点击重试');}
  return request;
}
