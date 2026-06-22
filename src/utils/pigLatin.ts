const VOWELS = 'aeiouAEIOU';

export function toPigLatin(word: string): string {
  if (!word) return '';

  if (VOWELS.includes(word[0])) {
    return word + 'way';
  }

  for (let i = 1; i < word.length; i++) {
    if (VOWELS.includes(word[i])) {
      return word.slice(i) + word.slice(0, i) + 'ay';
    }
  }

  return word + 'ay';
}
