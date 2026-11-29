import { getDifficultyForLevel } from '../scoring.ts';
import { slugifyCanonicalId } from '../matcher.ts';
import type {
  KnownAnswer,
  QuestionDifficultyTag,
  TowerQuestion,
} from '../types.ts';

export type RawAnswerSpec = string | [canonicalName: string, ...aliases: string[]];

export interface RawLevelQuestion {
  id: string;
  level: number;
  difficultyTag?: QuestionDifficultyTag;
  thematicTags?: string[];
  prompt: string;
  mostObviousAnswer?: string;
  trapSourceLevel?: number;
  obviousAnswers: string[];
  answers: RawAnswerSpec[];
  closedCanonicalPool?: boolean;
  referenceNotes: string;
}

export function inferDifficultyTagFromLevel(level: number): QuestionDifficultyTag {
  if (level <= 3) return 'facil';
  if (level <= 6) return 'medio';
  if (level <= 10) return 'dificil';
  return 'extremo';
}

export function buildKnownAnswers(specs: RawAnswerSpec[]): KnownAnswer[] {
  return specs.map((spec) => {
    if (typeof spec === 'string') {
      return {
        canonicalId: slugifyCanonicalId(spec),
        canonicalName: spec,
        aliases: [],
      };
    }
    const [canonicalName, ...aliases] = spec;
    return {
      canonicalId: slugifyCanonicalId(canonicalName),
      canonicalName,
      aliases,
    };
  });
}

export function hydrateTowerQuestions(
  topicId: string,
  topicName: string,
  raws: RawLevelQuestion[]
): TowerQuestion[] {
  return raws.map((raw) => {
    const knownAnswers = buildKnownAnswers(raw.answers);
    const desiredObvious =
      raw.mostObviousAnswer?.trim() ||
      raw.obviousAnswers[0]?.trim() ||
      knownAnswers[0]?.canonicalName ||
      '';
    const desiredId = slugifyCanonicalId(desiredObvious);
    const matchedKnown = knownAnswers.find(
      (ka) =>
        ka.canonicalId === desiredId ||
        ka.aliases.some((alias) => slugifyCanonicalId(alias) === desiredId)
    );
    const mostObviousAnswer = matchedKnown?.canonicalName ?? desiredObvious;
    const mostObviousCanonicalId =
      matchedKnown?.canonicalId ?? slugifyCanonicalId(mostObviousAnswer);

    return {
      id: `${topicId}-${raw.id}`,
      level: raw.level,
      topicId,
      topicName,
      difficulty: getDifficultyForLevel(raw.level),
      difficultyTag: raw.difficultyTag ?? inferDifficultyTagFromLevel(raw.level),
      thematicTags: raw.thematicTags ?? [],
      prompt: raw.prompt,
      mostObviousAnswer,
      mostObviousCanonicalId,
      trapSourceLevel: raw.trapSourceLevel,
      obviousAnswers: raw.obviousAnswers.length > 0 ? raw.obviousAnswers : [mostObviousAnswer],
      knownAnswers,
      closedCanonicalPool: raw.closedCanonicalPool,
      referenceNotes: raw.referenceNotes,
    };
  });
}
