import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { loadProjectData, onDbChange } from './lib/db';
import type { ProjectData } from './lib/types';

export interface Route {
  name: 'home' | 'field' | 'sheets' | 'send' | 'processes' | 'check';
  projectId?: string;
  params: URLSearchParams;
}

/** 화면 주소: #/ 처음 · #/p/{방문} 도면 · /sheets 도면 넣기 · /processes 방문 정보·공정 표 · /check 끝내기 전 확인 · /send PC로 보내기 */
export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'p' && parts[1]) {
    const sub = parts[2];
    const name = sub === 'sheets' || sub === 'send' || sub === 'processes' || sub === 'check' ? sub : 'field';
    return { name, projectId: decodeURIComponent(parts[1]), params };
  }
  return { name: 'home', params };
}

export function useRoute(): Route {
  const [state, setState] = useState(() => ({ hash: location.hash, route: parseHash(location.hash) }));
  useEffect(() => {
    const on = () => setState((s) => (s.hash === location.hash ? s : { hash: location.hash, route: parseHash(location.hash) }));
    window.addEventListener('hashchange', on);
    // 처음 그린 뒤 이 줄이 붙기 전에 주소가 바뀌었을 수 있다(기록을 열자마자 핀 주소로 가면 핀이 안 열리던 문제)
    on();
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return state.route;
}

export function go(path: string): void {
  location.hash = path;
}

/** 방문 하나의 모든 기록. 저장소가 바뀌면 다시 읽는다. */
export function useProjectData(projectId: string | undefined): { data: ProjectData | null | undefined; reload(): void } {
  const [data, setData] = useState<ProjectData | null | undefined>(undefined);
  const seq = useRef(0);
  const reload = useCallback(() => {
    if (!projectId) return;
    const my = ++seq.current;
    loadProjectData(projectId).then((d) => {
      if (my === seq.current) setData(d);
    });
  }, [projectId]);
  useEffect(() => {
    setData(undefined);
    reload();
    return onDbChange((id) => {
      if (!id || id === projectId) reload();
    });
  }, [projectId, reload]);
  return { data, reload };
}

/** 입력을 멈추고 잠시 뒤 저장 */
export function useDebouncedSave<T>(save: (v: T) => void, delay = 500) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<{ v: T } | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (pending.current) {
      const { v } = pending.current;
      pending.current = null;
      saveRef.current(v);
    }
  }, []);
  const schedule = useCallback(
    (v: T) => {
      pending.current = { v };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    [delay, flush],
  );
  useEffect(() => {
    // 다른 앱(카메라 등)으로 넘어가거나 화면이 꺼지면 바로 저장 — 그사이 브라우저가 꺼져도 남게
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
  return { schedule, flush };
}

/** 화면이 숨겨질 때(다른 앱·화면 꺼짐) 한 번 부른다 */
export function useOnHidden(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'hidden') ref.current();
    };
    const onPageHide = () => ref.current();
    document.addEventListener('visibilitychange', on);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', on);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);
}
