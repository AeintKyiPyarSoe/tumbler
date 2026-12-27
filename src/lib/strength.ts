// Loaded on demand: the dictionaries are far larger than the rest of the app.
import { ZxcvbnFactory } from '@zxcvbn-ts/core'
import * as common from '@zxcvbn-ts/language-common'
import * as english from '@zxcvbn-ts/language-en'

const zxcvbn = new ZxcvbnFactory({
  translations: english.translations,
  graphs: common.adjacencyGraphs,
  dictionary: { ...common.dictionary, ...english.dictionary },
})

export interface Strength {
  /** 0 (guessed at once) to 4 (very hard to guess) */
  score: number
  /** log10 of the guesses a clever attacker needs */
  guessesLog10: number
  advice: string
}

export function measure(password: string, context: string[] = []): Strength {
  // zxcvbn slows down on very long input, and 100 characters are plenty to judge.
  const { score, guessesLog10, feedback } = zxcvbn.check(password.slice(0, 100), context)
  return { score, guessesLog10, advice: feedback.warning || feedback.suggestions[0] || '' }
}

/** 4,096 common words, so each word adds exactly 12 bits. */
export const words: readonly string[] = [
  ...new Set(
    (english.dictionary['commonWords-en'] as string[]).filter(
      (w) => /^[a-z]{4,7}$/.test(w) && !/fuck|shit|bitch|cunt|slut|whore|rape|nigg|fag|dick|cock|puss|porn|sex|tits|nazi|kill|penis|vagina|bastard|damn|crap|piss|boob/.test(w),
    ),
  ),
].slice(0, 4096)
