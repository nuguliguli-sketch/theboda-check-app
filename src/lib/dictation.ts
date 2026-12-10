/** 말로 입력(브라우저 받아쓰기) — 「본 것」 칸에 쓴다. 녹음 파일은 만들지 않는다. */

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SRCtor = new () => SpeechRecognitionLike;

function speechCtor(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canDictate(): boolean {
  return typeof window !== 'undefined' && !!speechCtor();
}

export interface Dictation {
  stop(): void;
}

/** 한국어 받아쓰기. 확정된 글은 onFinal, 말하는 중의 글은 onInterim 으로 */
export function startDictation(handlers: {
  onInterim(text: string): void;
  onFinal(text: string): void;
  onError(message: string): void;
  onEnd(): void;
}): Dictation {
  const Ctor = speechCtor();
  if (!Ctor) {
    handlers.onError('이 브라우저는 말로 입력을 지원하지 않아요. 키보드의 마이크 단추를 써 주세요.');
    handlers.onEnd();
    return { stop() {} };
  }
  const rec = new Ctor();
  rec.lang = 'ko-KR';
  rec.interimResults = true;
  rec.continuous = true;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) handlers.onFinal(r[0].transcript.trim());
      else interim += r[0].transcript;
    }
    handlers.onInterim(interim.trim());
  };
  rec.onerror = (e) => {
    const msg: Record<string, string> = {
      'not-allowed': '마이크 사용이 막혀 있어요. 브라우저 설정에서 마이크를 허용해 주세요.',
      'service-not-allowed': '이 브라우저에서는 말로 입력을 쓸 수 없어요. 키보드의 마이크 단추를 써 주세요.',
      network: '말로 입력은 인터넷이 필요해요. 키보드의 마이크 단추를 써 보세요.',
      'no-speech': '말소리가 들리지 않았어요. 다시 눌러 말해 주세요.',
      'audio-capture': '마이크를 찾을 수 없어요.',
    };
    if (e.error !== 'aborted') handlers.onError(msg[e.error] ?? '말로 입력이 멈췄어요. 다시 눌러 주세요.');
  };
  rec.onend = () => handlers.onEnd();
  try {
    rec.start();
  } catch {
    handlers.onError('말로 입력을 시작하지 못했어요. 다시 눌러 주세요.');
    handlers.onEnd();
  }
  return { stop: () => rec.stop() };
}
