'use server';
/** What the pages do on the server: sign in and out, choose the mood, forget a memory */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from './db';
import { forget } from './memory';
import { endSession, requireUser, startSession } from './session';
import { checkCode, phoneNumber, sendCode, SignInError } from './sign-in';
import { isMood } from './vesper';

export interface CodeState { phone?: string; shownCode?: string; error?: string }

export async function askForCode(_state: CodeState, form: FormData): Promise<CodeState> {
  const phone = phoneNumber(String(form.get('phone') ?? ''));
  if (!phone) return { error: 'Type your phone number, like 024 123 4567 or +233 24 123 4567.' };
  try {
    return { phone, ...(await sendCode(phone)) };
  } catch (err) {
    if (err instanceof SignInError) return { error: err.message };
    console.error('[sign-in]', (err as Error).message);
    return { error: "The code couldn't be sent. Try again in a minute." };
  }
}

export async function signIn(state: CodeState, form: FormData): Promise<CodeState> {
  const phone = phoneNumber(String(form.get('phone') ?? ''));
  if (!phone) return { error: 'Start again with your phone number.' };
  let problem: string | null;
  try {
    problem = await checkCode(phone, String(form.get('code') ?? '').trim());
  } catch (err) {
    console.error('[sign-in]', (err as Error).message);
    problem = "The code couldn't be checked. Try again in a minute.";
  }
  if (problem) return { ...state, phone, error: problem };
  await startSession(phone);
  redirect('/');
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect('/login');
}

export async function chooseMood(mood: string): Promise<void> {
  const user = await requireUser();
  if (isMood(mood)) await db.run('UPDATE users SET mood = ? WHERE id = ?', mood, user.id);
}

export async function forgetMemory(form: FormData): Promise<void> {
  const user = await requireUser();
  await forget(user.id, String(form.get('id') ?? ''));
  revalidatePath('/memory');
}
