// Class codes: short, friendly Spanish words (4 letters, A-Z only).
export const WORDS = [
  'MATE', 'SOPA', 'PATO', 'LUNA', 'RAYO', 'TUKI', 'MESA', 'GATO', 'PERA', 'UVAS',
  'ROSA', 'AZUL', 'OSOS', 'NUBE', 'TREN', 'BOTE', 'CASA', 'CAMA', 'DADO', 'FLOR',
  'GOMA', 'HOJA', 'ISLA', 'JUGO', 'KIWI', 'LIMA', 'MONO', 'NOTA', 'OLAS', 'PAPA',
  'RANA', 'SAPO', 'TAZA', 'VELA', 'BOLA', 'COCO', 'DEDO', 'FOCA', 'HADA', 'IDEA',
  'LORO', 'MIEL', 'NIDO', 'OVNI', 'PINO', 'PUMA', 'RISA', 'TACO', 'TUBO', 'VASO',
  'YOGA', 'ZUMO', 'ALAS', 'ARCO', 'AUTO', 'BESO', 'CAFE', 'COPA', 'CUNA', 'FOTO',
  'MAPA', 'PISO', 'SALA', 'ARPA', 'DAMA', 'ELFO', 'GOTA', 'LAGO', 'MORA', 'RIMA',
  'SEDA', 'TOPO', 'VELO', 'ZAPA',
];

// Unlucky or rude-looking combinations the random fallback must never produce.
const BAD = new Set([
  'CACA', 'CAGA', 'CAGO', 'CULO', 'CULA', 'PEDO', 'PITO', 'POTO', 'PIJA', 'PIJO', 'MEAR', 'MEON',
  'PUTA', 'PUTO', 'TETA', 'COGE', 'COJO', 'CUCA', 'PEPA', 'PIPI', 'POPO', 'HOMO', 'NAZI', 'MIAR',
  'MOCO', 'CAGU', 'COCA', 'JODA', 'JOTO', 'KAKA', 'GILA', 'LELO', 'TETE', 'TOTO', 'POLA', 'VERO',
]);

const CONSONANTS = 'BCDFGJKLMNPRSTVZ';
const VOWELS = 'AEIOU';

function pick(str, rnd) {
  return str[Math.floor(rnd() * str.length)];
}

/** Picks a free code: a friendly word when one is left, otherwise a random consonant-vowel pattern. */
export function pickCode(taken, rnd = Math.random) {
  const free = WORDS.filter((w) => !taken.has(w));
  if (free.length) return free[Math.floor(rnd() * free.length)];
  for (let i = 0; i < 5000; i++) {
    const code = pick(CONSONANTS, rnd) + pick(VOWELS, rnd) + pick(CONSONANTS, rnd) + pick(VOWELS, rnd);
    if (!taken.has(code) && !BAD.has(code)) return code;
  }
  throw new Error('no free class code');
}
