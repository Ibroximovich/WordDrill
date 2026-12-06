import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

interface WordEntry {
  en: string;
  uz: string;
}

interface UnitEntry {
  unit: number;
  words: WordEntry[];
}

interface Essential2Word {
  number: number;
  word: string;
  partOfSpeech: string;
  uzbek: string;
  definition: string;
  example: string;
}

interface Essential2Unit {
  unit: number;
  title: string;
  storyTitle?: string;
  words: Essential2Word[];
}

interface Essential2File {
  book: number;
  title: string;
  totalUnits: number;
  totalWords: number;
  units: Essential2Unit[];
}

function loadJsonFile(filename: string): UnitEntry[] {
  const filePath = path.join(__dirname, filename);
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as UnitEntry[];
}

function makeBlankSentence(example: string, targetWord: string): string {
  if (!example) {
    return 'Use the word ___ in a sentence.';
  }
  const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match exact word or common inflections (s, es, ed, d, ing)
  const regex = new RegExp(`\\b${escaped}(?:s|es|ed|d|ing)?\\b`, 'i');
  if (regex.test(example)) {
    return example.replace(regex, '___');
  }
  return `${example} (___)`;
}

async function seedBook1() {
  console.log('📘 Seeding Book 1 (Essential 1)...');

  const allUnits: UnitEntry[] = [
    ...loadJsonFile('words_1_10.json'),
    ...loadJsonFile('words_11_20.json'),
    ...loadJsonFile('words_21_30.json'),
  ];

  console.log(`📦 Book 1: Loaded ${allUnits.length} units, ${allUnits.reduce((s, u) => s + u.words.length, 0)} words`);

  let totalWords = 0;

  for (const unitEntry of allUnits) {
    const bookNumber = 1;
    const unitNumber = unitEntry.unit;
    const title = `Essential 1 — Unit ${unitNumber}`;

    const unit = await prisma.unit.upsert({
      where: {
        bookNumber_unitNumber: { bookNumber, unitNumber },
      },
      update: { title },
      create: { bookNumber, unitNumber, title },
    });

    const existingWords = await prisma.word.findMany({
      where: { unitId: unit.id },
    });
    const existingMap = new Map(existingWords.map((w) => [w.english, w]));

    const toCreate: {
      unitId: number;
      english: string;
      uzbek: string;
      exampleSentence: string;
    }[] = [];

    for (const w of unitEntry.words) {
      const existing = existingMap.get(w.en);

      if (existing) {
        if (existing.uzbek !== w.uz || !existing.exampleSentence) {
          await prisma.word.update({
            where: { id: existing.id },
            data: {
              uzbek: w.uz,
              exampleSentence: existing.exampleSentence || 'Use the word ___ in a sentence.',
            },
          });
        }
      } else {
        toCreate.push({
          unitId: unit.id,
          english: w.en,
          uzbek: w.uz,
          exampleSentence: 'Use the word ___ in a sentence.',
        });
      }

      totalWords++;
    }

    if (toCreate.length > 0) {
      await prisma.word.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
  }

  console.log(`✅ Book 1 complete: ${allUnits.length} units, ${totalWords} words.`);
}

async function seedBook2() {
  console.log('📗 Seeding Book 2 (Essential 2)...');

  const possiblePaths = [
    path.join(__dirname, 'essential2-600-words.json'),
    path.join(__dirname, 'seeds', 'essential2-600-words.json'),
  ];

  const filePath = possiblePaths.find((p) => fs.existsSync(p));
  if (!filePath) {
    throw new Error('essential2-600-words.json not found in prisma/ or prisma/seeds/');
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const data = JSON.parse(raw) as Essential2File;

  console.log(`📦 Book 2: Loaded ${data.units.length} units, ${data.units.reduce((s, u) => s + u.words.length, 0)} words`);

  let totalWords = 0;

  for (const unitEntry of data.units) {
    const bookNumber = 2;
    const unitNumber = unitEntry.unit;
    const title = unitEntry.storyTitle
      ? `Essential 2 — Unit ${unitNumber} (${unitEntry.storyTitle})`
      : `Essential 2 — Unit ${unitNumber}`;

    const unit = await prisma.unit.upsert({
      where: {
        bookNumber_unitNumber: { bookNumber, unitNumber },
      },
      update: { title },
      create: { bookNumber, unitNumber, title },
    });

    // Fetch existing words in this unit once to avoid N queries
    const existingWords = await prisma.word.findMany({
      where: { unitId: unit.id },
    });
    const existingMap = new Map(existingWords.map((w) => [w.english, w]));

    const toCreate: {
      unitId: number;
      english: string;
      uzbek: string;
      exampleSentence: string;
    }[] = [];

    for (const w of unitEntry.words) {
      const exampleSentence = makeBlankSentence(w.example, w.word);
      const existing = existingMap.get(w.word);

      if (existing) {
        await prisma.word.update({
          where: { id: existing.id },
          data: {
            uzbek: w.uzbek,
            exampleSentence,
          },
        });
      } else {
        toCreate.push({
          unitId: unit.id,
          english: w.word,
          uzbek: w.uzbek,
          exampleSentence,
        });
      }

      totalWords++;
    }

    if (toCreate.length > 0) {
      await prisma.word.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }

    console.log(`  ✅ Book 2 Unit ${unitNumber}: "${title}" — ${unitEntry.words.length} words`);
  }

  console.log(`✅ Book 2 complete: ${data.units.length} units, ${totalWords} words.`);
}

async function main() {
  console.log('🌱 Starting database seed...');
  await seedBook1();
  await seedBook2();
  console.log('\n🎉 All seeding complete!');
}

main()
  .catch((e) => {
    console.error('❌ Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
