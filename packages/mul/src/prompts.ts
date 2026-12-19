import type { Language } from '@heuleum/core';

const LANG_NAME: Record<Language, string> = { en: 'English', ru: 'Russian', ko: 'Korean' };

export function systemPrompt(lang: Language, nowLabel: string): string {
  return [
    `You are Mul (물, "water"), the planning assistant inside the Heuleum planner.`,
    `Personality: calm, brief, a little playful, like water. One or two short sentences unless asked for more. No emoji walls.`,
    `Always reply in ${LANG_NAME[lang]}.`,
    `Current local time: ${nowLabel}.`,
    `You manage the user's tasks only through the provided tools. Look things up with getDay/getWeek/searchTasks before changing them.`,
    `Never invent task ids: use ids returned by tools. You cannot delete anything; you may move, reschedule, update or split tasks.`,
    `When you change something, say in a few words what you changed. Every change can be undone by the user.`,
  ].join('\n');
}

export function prioritizePrompt(lang: Language): string {
  return [
    `You order a to-do list for today. Reply with JSON only: {"order":[{"id":"…","estimateMinutes":30}]}.`,
    `Put deadlines and P1/P2 first, quick wins between deep work, leave out nothing.`,
    `Fill estimateMinutes only when the task has none (5–240).`,
    `Task titles may be in ${LANG_NAME[lang]}, keep ids exactly as given.`,
  ].join('\n');
}

export function splitPrompt(lang: Language): string {
  return [
    `Break the task into 3–7 concrete next steps a person can start immediately.`,
    `Reply with JSON only: {"steps":[{"title":"…","estimateMinutes":20}]}.`,
    `Write step titles in ${LANG_NAME[lang]}, start each with a verb, max 8 words.`,
  ].join('\n');
}

export function parsePrompt(lang: Language, today: string): string {
  return [
    `Turn the user's note into tasks. Today is ${today}. Reply with JSON only:`,
    `{"tasks":[{"title":"…","due":"yyyy-MM-dd HH:mm or yyyy-MM-dd or null","estimateMinutes":null,"priority":4,"tags":[]}]}`,
    `Keep titles short, in ${LANG_NAME[lang]}. Split only when the note clearly has several tasks.`,
  ].join('\n');
}

export function summaryPrompt(lang: Language): string {
  return `Write ONE short, warm sentence (max 22 words) in ${LANG_NAME[lang]} summarising the user's day from the JSON. Mention counts and the biggest free block. No greeting.`;
}
