// Browser memory only: keep the verified URL, never proxy or publish recordings.
const recordings = new Map<string, HTMLAudioElement>();
const LIMIT = 12;
let playing: HTMLAudioElement | undefined;
export function prepareRecording(source: string) {
  if (typeof Audio === 'undefined') return;
  let audio = recordings.get(source);
  if (audio) { recordings.delete(source); recordings.set(source, audio); return audio; }
  if (typeof document !== 'undefined' && source.startsWith('https://')) {
    const origin = new URL(source).origin;
    if (![...document.querySelectorAll<HTMLLinkElement>('link[rel=preconnect]')].some(link => link.href === origin || link.href === origin+'/')) {
      const link = document.createElement('link'); link.rel = 'preconnect'; link.href = origin; document.head.append(link);
    }
  }
  audio = new Audio(source); audio.preload = 'auto'; recordings.set(source, audio);
  audio.onerror = () => { if (audio !== playing) recordings.delete(source); };
  audio.load?.();
  for (const [key, old] of recordings) {
    if (recordings.size <= LIMIT) break;
    if (old === playing) continue;
    recordings.delete(key); old.pause(); old.removeAttribute?.('src'); old.load?.();
  }
  return audio;
}
export function recordingPlaying(audio?: HTMLAudioElement) { playing = audio; }
export function discardRecording(source: string) { recordings.delete(source); }

type Voice = { lang: string; localService?: boolean; default?: boolean };
// Rank English synthesis voices for recovery, independently of reference recordings.
export function sentenceVoices<T extends Voice>(voices: T[], accent: 'UK'|'US') {
  const wanted = accent === 'UK' ? 'en-gb' : 'en-us';
  const english = voices.filter(v => /^en(?:-|$)/i.test(v.lang.replaceAll('_','-')));
  const rank = (v:T) => (v.localService === true ? 0 : 4) + (v.lang.toLowerCase().replaceAll('_','-').startsWith(wanted) ? 0 : 2) + (v.default ? 0 : 1);
  return english.map((v,i)=>({v,i})).sort((a,b)=>rank(a.v)-rank(b.v)||a.i-b.i).map(x=>x.v);
}
export function speechChunks(text: string) {
  const words = text.replace(/\*\*/g,'').trim().split(/\s+/).filter(Boolean), chunks:string[]=[];
  let current='';
  for (const word of words) {
    if (current && current.length+word.length+1>140) { chunks.push(current); current=''; }
    let rest=word;
    while(rest.length>140){if(current){chunks.push(current);current='';}chunks.push(rest.slice(0,140));rest=rest.slice(140);}
    if(rest)current+=(current?' ':'')+rest;
  }
  if(current)chunks.push(current);
  return chunks;
}
