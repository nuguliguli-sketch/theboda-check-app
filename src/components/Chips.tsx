/**
 * 하나만 고르는 단추 묶음(공정 · 결과 · 출처 · 끝내기 전 확인의 답).
 * 한 번 누르면 고르고, 고른 단추를 다시 누르면 빈칸으로. 누르는 즉시 저장한다.
 * 화면 값은 여기서 바로 바꾸고 저장은 뒤따라간다(빠르게 눌러도 앞의 누름이 사라지지 않게), 저장이 실패하면 되돌린다.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { errorText, toast } from './ui';

export function ChoiceChips(props: {
  id: string;
  label: ComponentChildren;
  options: readonly string[];
  value: string;
  onSave(next: string): Promise<unknown>;
  /** 단추 아래 작은 안내 */
  note?: ComponentChildren;
  /** 고른 단추에 붙일 뜻 이름(읽어 주기용) — 예: 「공정」 */
  name: string;
}) {
  const [chosen, setChosen] = useState(props.value);
  const curRef = useRef(chosen);
  const savedRef = useRef(chosen);
  const savingRef = useRef(0);
  useEffect(() => {
    // 저장 중이 아닐 때만 저장된 값(다른 화면·다른 기기에서 바뀐 값)으로 맞춘다
    if (savingRef.current === 0) {
      curRef.current = savedRef.current = props.value;
      setChosen(props.value);
    }
  }, [props.id, props.value]);
  // 목록에 없는 값(지운 공정·다른 기기에서 온 값)도 눌린 칸으로 보이게
  const words = chosen && !props.options.includes(chosen) ? [...props.options, chosen] : props.options;
  const tap = (w: string) => {
    const next = curRef.current === w ? '' : w;
    curRef.current = next;
    setChosen(next);
    savingRef.current += 1;
    props
      .onSave(next)
      .then(() => {
        savedRef.current = next;
      })
      .catch((e) => {
        curRef.current = savedRef.current;
        setChosen(savedRef.current);
        toast(`${props.name} — 저장하지 못했어요. ${errorText(e)}`, true);
      })
      .finally(() => {
        savingRef.current -= 1;
      });
  };
  const labelId = `chips-${props.name}-${props.id}`;
  return (
    <div class="field-group">
      <span class="group-label" id={labelId}>
        {props.label}
      </span>
      <div class="chips" role="group" aria-labelledby={labelId}>
        {words.map((w) => (
          <button key={w} type="button" class="chip" aria-pressed={chosen === w} onClick={() => tap(w)}>
            {w}
          </button>
        ))}
      </div>
      {props.note}
    </div>
  );
}
