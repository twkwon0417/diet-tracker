/**
 * campus.js — 교내 정보(학식 영업시간, 학사일정)와 학식 고르기 로직.
 * 데이터: ../data/campus.json (학기마다 날짜·시간을 손으로 갱신)
 */
const Campus = (() => {
  'use strict';

  let data = null;

  async function load() {
    try {
      const res = await fetch('../data/campus.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch (e) {
      console.error('교내 정보를 불러오지 못했어요.', e);
    }
    return data;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const WD = '일월화수목금토';

  function hoursFor(d) {
    const h = data.cafeteria.hours;
    const day = d.getDay();
    return day === 0 ? h.sun : day === 6 ? h.sat : h.weekday;
  }

  /** 지금 학식이 열었는지 (기기 시계 기준) */
  function openStatus(now = new Date()) {
    if (!data) return null;
    const m = now.getHours() * 60 + now.getMinutes();
    const today = hoursFor(now);
    if (today && m >= toMin(today[0]) && m < toMin(today[1])) {
      const left = toMin(today[1]) - m;
      return { open: true, text: left <= 30 ? `${left}분 뒤 닫아요` : `${today[1]}까지` };
    }
    if (today && m < toMin(today[0])) return { open: false, text: `오늘 ${today[0]}에 열어요` };
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      const h = hoursFor(d);
      if (h) return { open: false, text: `${i === 1 ? '내일' : WD[d.getDay()] + '요일'} ${h[0]}에 열어요` };
    }
    return { open: false, text: '영업시간 정보가 없어요' };
  }

  /** 날짜의 학기·주차와 가까운 일정 */
  function semesterInfo(dateKey) {
    if (!data) return null;
    const sem = data.semesters.find((s) => dateKey >= s.start && dateKey <= s.end);
    const current = data.events.find((e) => dateKey >= e.start && dateKey <= e.end);
    if (!sem) {
      const m = fromKey(dateKey).getMonth() + 1;
      return { mode: 'break', text: m >= 6 && m <= 8 ? '여름방학' : '겨울방학', exam: false };
    }
    const week = Math.floor(daysBetween(sem.start, dateKey) / 7) + 1;
    let text = `${sem.name} ${week}주차`;
    let exam = false;
    if (current) {
      const nth = daysBetween(current.start, dateKey) + 1;
      text += ` · ${current.name} ${nth}일째`;
      exam = current.type === 'exam';
    } else {
      const next = data.events.filter((e) => e.start > dateKey && e.start <= sem.end)
        .sort((a, b) => a.start.localeCompare(b.start))[0];
      if (next) {
        const dd = daysBetween(dateKey, next.start);
        if (dd <= 30) text += ` · ${next.name} D-${dd}`;
        if (next.type === 'exam' && dd <= 7) exam = true;
      }
    }
    return { mode: 'semester', text, exam };
  }

  /**
   * 학식 메뉴 고르기.
   * @param foods 학식 음식(가격 있는 것)
   * @param opts { budget, kcalLeft, scenario }
   */
  function picks(foods, { budget = Infinity, kcalLeft = null, scenario = 'balanced', band = false } = {}) {
    // 한 끼가 되는 메뉴만 (공기밥·사이드 제외)
    let meals = foods.filter((f) => isMeal(f) && f.price && f.price <= budget);
    // band: 예산 근처(예산-3천원 ~ 예산) 메뉴를 우선해 예산 칩마다 다른 메뉴가 나오게
    if (band && Number.isFinite(budget)) {
      const near = meals.filter((f) => f.price > budget - 3000);
      if (near.length >= 3) meals = near;
    }
    let pool = meals;
    if (kcalLeft != null && kcalLeft > 250) {
      const fit = meals.filter((f) => f.kcal <= kcalLeft + 100);
      if (fit.length >= 2) pool = fit;
    }
    const score = {
      'kcal-over': (f) => -f.kcal,
      'fat-high': (f) => -(f.fat * 9) / f.kcal,
      'carbs-high': (f) => -(f.carbs * 4) / f.kcal + f.protein / 200,
      'kcal-low': (f) => f.kcal / f.price,
    }[scenario] || ((f) => f.protein / f.price);
    return [...pool].sort((a, b) => score(b) - score(a));
  }

  /** 시나리오별로 어떤 기준으로 골랐는지 한 줄 설명 */
  function pickReason(scenario) {
    return {
      'kcal-over': '가벼운 순',
      'fat-high': '기름기 적은 순',
      'carbs-high': '탄수화물 적은 순',
      'kcal-low': '든든한 순',
    }[scenario] || '단백질 가성비 순';
  }

  const proteinPer1000 = (f) => (f.price ? (f.protein / f.price) * 1000 : 0);
  /** 한 끼가 되는 메뉴인지 (공기밥·편육·튀김 같은 곁들임 제외) */
  function isMeal(f) { return f.kcal >= 350; }

  return {
    load,
    isReady: () => !!data,
    info: () => data,
    openStatus,
    semesterInfo,
    picks,
    pickReason,
    proteinPer1000,
    isMeal,
    toKey,
  };
})();
