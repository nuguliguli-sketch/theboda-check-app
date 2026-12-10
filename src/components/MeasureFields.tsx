/**
 * 잰 값: 이름 · 값 · 단위 줄 + 빠른 단추(높이 mm · 깊이 mm · 폭 mm · 기울기 % · 수분 배율 배 · 시간 분).
 * 글은 입력을 멈추면 저장, 줄 더하기·지우기는 바로 저장.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { updatePin } from '../lib/db';
import { formatMeasure } from '../lib/record';
import { QUICK_MEASURES, type Measure, type Pin } from '../lib/types';
import { useDebouncedSave } from '../hooks';
import { confirmDialog } from './ui';

export function MeasureFields(props: { pin: Pin }) {
  const { pin } = props;
  const [measures, setMeasures] = useState<Measure[]>(pin.measures ?? []);
  const editing = useRef(false);
  useEffect(() => {
    if (editing.current) return;
    setMeasures(pin.measures ?? []);
  }, [pin.id, pin.updatedAt]);

  const saveMeasures = useDebouncedSave<Measure[]>((v) => updatePin(pin.id, { measures: v }));

  const change = (next: Measure[], now = false) => {
    setMeasures(next);
    saveMeasures.schedule(next);
    if (now) saveMeasures.flush();
  };
  const focusIn = () => (editing.current = true);
  const focusOut = () => {
    editing.current = false;
    saveMeasures.flush();
  };

  return (
    <div class="field-group">
      <span class="group-label">
        잰 값 <span class="cap">잰 값이 있으면 첫 사진은 줄자 눈금과 기준선이 함께 보이게</span>
      </span>
      {measures.map((m, i) => (
        <div class="measure-row" key={i}>
          <input
            class="input measure-name"
            aria-label="잰 것 이름"
            value={m.name}
            placeholder="이름"
            onFocus={focusIn}
            onBlur={focusOut}
            onInput={(e) => change(measures.map((x, j) => (j === i ? { ...x, name: e.currentTarget.value } : x)))}
          />
          <input
            class="input measure-value"
            aria-label={`${m.name || '잰 값'} 값`}
            value={m.value}
            inputMode="decimal"
            placeholder="값"
            onFocus={focusIn}
            onBlur={focusOut}
            onInput={(e) => change(measures.map((x, j) => (j === i ? { ...x, value: e.currentTarget.value } : x)))}
          />
          <input
            class="input measure-unit"
            aria-label="단위"
            value={m.unit}
            placeholder="단위"
            onFocus={focusIn}
            onBlur={focusOut}
            onInput={(e) => change(measures.map((x, j) => (j === i ? { ...x, unit: e.currentTarget.value } : x)))}
          />
          <button
            class="link danger"
            type="button"
            aria-label={`${m.name || '잰 값'} 지우기`}
            onClick={async () => {
              if (m.value.trim()) {
                const ok = await confirmDialog({ title: `「${formatMeasure(m)}」을 지울까요?`, message: '지운 잰 값은 되돌릴 수 없어요.', confirmLabel: '잰 값 지우기', danger: true });
                if (!ok) return;
              }
              change(
                measures.filter((_, j) => j !== i),
                true,
              );
            }}
          >
            지우기
          </button>
        </div>
      ))}
      <div class="chips">
        {QUICK_MEASURES.map((q) => (
          <button key={q.name} type="button" class="chip" onClick={() => change([...measures, { name: q.name, value: '', unit: q.unit }], true)}>
            + {q.name} {q.unit}
          </button>
        ))}
        <button type="button" class="chip" onClick={() => change([...measures, { name: '', value: '', unit: '' }], true)}>
          + 직접 적기
        </button>
      </div>
    </div>
  );
}
