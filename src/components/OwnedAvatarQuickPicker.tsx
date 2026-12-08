import React, { useMemo } from 'react';
import {
  AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
  getAvatarById,
  isValidAvatarId,
} from '../game/avatarCatalog';
import { resolveSafeActiveAvatarId } from '../game/economyRules';
import { PixelIcon } from '../pixel/PixelIcons';
import { AvatarPortrait } from './AvatarSprite';

/**
 * Resolves `count` participant avatar IDs strictly from `unlockedAvatarIds`.
 * - Respects each slot's explicit `preferredIds[idx]` whenever it is valid and owned.
 * - When a slot has no explicit choice yet and 2+ avatars are owned, assigns distinct
 *   owned avatars across slots (anchoring slot 0 to `primaryAvatarId`) so local
 *   multiplayer modes don't force identical defaults when multiple avatars are unlocked.
 */
export function resolveDistinctOwnedAvatars(
  count: number,
  preferredIds: readonly (string | undefined)[] | undefined,
  unlockedAvatarIds: readonly string[] | undefined,
  primaryAvatarId?: string
): string[] {
  const safeUnlocked =
    unlockedAvatarIds && unlockedAvatarIds.length > 0
      ? AVATAR_CATALOG.filter(
          (a) => a.unlockedByDefault || unlockedAvatarIds.includes(a.id)
        ).map((a) => a.id)
      : [DEFAULT_AVATAR_ID];

  const unlockedSet = new Set(safeUnlocked);
  const safePrimary = resolveSafeActiveAvatarId(primaryAvatarId, safeUnlocked);
  const orderedPool = [
    safePrimary,
    ...safeUnlocked.filter((id) => id !== safePrimary),
  ];

  return Array.from({ length: count }, (_, idx) => {
    const candidate = preferredIds?.[idx];
    if (candidate && isValidAvatarId(candidate) && unlockedSet.has(candidate)) {
      return candidate;
    }
    return orderedPool[idx % orderedPool.length] ?? DEFAULT_AVATAR_ID;
  });
}

export interface OwnedAvatarQuickPickerProps {
  selectedAvatarId: string;
  unlockedAvatarIds: readonly string[];
  onSelectAvatar: (avatarId: string) => void;
  label?: string;
  onOpenStore?: () => void;
  compact?: boolean;
  /** When true (e.g. Versus Online lobby), renders EXCLUSIVELY owned/unlocked avatars (zero locked/greyed items) */
  onlyOwned?: boolean;
  testIdPrefix?: string;
}

export const OwnedAvatarQuickPicker: React.FC<OwnedAvatarQuickPickerProps> = ({
  selectedAvatarId,
  unlockedAvatarIds,
  onSelectAvatar,
  label = 'PERSONAJE',
  onOpenStore,
  compact = false,
  onlyOwned = false,
  testIdPrefix = 'avatar-picker',
}) => {
  const unlockedSet = useMemo(() => {
    const s = new Set<string>([DEFAULT_AVATAR_ID]);
    for (const id of unlockedAvatarIds) s.add(id);
    return s;
  }, [unlockedAvatarIds]);

  const visibleAvatars = useMemo(
    () =>
      onlyOwned
        ? AVATAR_CATALOG.filter(
            (avatar) => avatar.unlockedByDefault || unlockedSet.has(avatar.id)
          )
        : AVATAR_CATALOG,
    [onlyOwned, unlockedSet]
  );

  const safeSelected = unlockedSet.has(selectedAvatarId)
    ? selectedAvatarId
    : DEFAULT_AVATAR_ID;
  const activeDef = getAvatarById(safeSelected);

  return (
    <div
      data-testid={`${testIdPrefix}-root`}
      className="rpg-inset px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-pixel-hud text-sm tracking-[0.12em] text-[#C4D0E5] uppercase">
          {label}:{' '}
          <strong className="text-[#F0C66A]">{activeDef.name}</strong>
        </span>
        {onOpenStore && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-open-store`}
            onClick={onOpenStore}
            className="inline-flex items-center gap-1 font-pixel-hud text-xs text-[#77D8D5] hover:text-[#FFFDF7] underline cursor-pointer"
          >
            <PixelIcon name="spark" size={12} />
            Tienda ({unlockedSet.size}/{AVATAR_CATALOG.length})
          </button>
        )}
      </div>

      <div
        role="radiogroup"
        aria-label={label}
        data-only-owned={onlyOwned ? 'true' : 'false'}
        className="mt-2 flex flex-wrap items-center gap-1.5"
      >
        {visibleAvatars.map((avatar) => {
          const isUnlocked =
            avatar.unlockedByDefault || unlockedSet.has(avatar.id);
          const isSelected = safeSelected === avatar.id;

          return (
            <button
              key={avatar.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={
                isUnlocked
                  ? `Seleccionar ${avatar.name}`
                  : `${avatar.name} (Bloqueado en tienda)`
              }
              data-testid={`${testIdPrefix}-option-${avatar.id}`}
              data-unlocked={isUnlocked ? 'true' : 'false'}
              disabled={!isUnlocked && !onOpenStore}
              onClick={() => {
                if (isUnlocked) {
                  onSelectAvatar(avatar.id);
                } else if (onOpenStore) {
                  onOpenStore();
                }
              }}
              title={
                isUnlocked
                  ? `${avatar.name} — ${avatar.title}`
                  : `${avatar.name} (Bloqueado · Desbloquéalo en Tienda)`
              }
              className={`relative flex items-center gap-1.5 border-2 px-2 py-1 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                isSelected
                  ? 'border-[#F0C66A] bg-[#243056] text-[#FFFDF7]'
                  : isUnlocked
                    ? 'border-[#394D70] bg-[#101426] text-[#D8CCB6] hover:border-[#77D8D5]'
                    : 'border-[#232D45] bg-[#0B0F1E] text-[#6E7A94] opacity-60'
              }`}
            >
              <AvatarPortrait
                avatarId={avatar.id}
                size={compact ? 22 : 26}
                alt=""
              />
              {!compact && (
                <span className="font-pixel-body text-xs font-bold whitespace-nowrap">
                  {avatar.name.split(' ')[0]}
                </span>
              )}
              {!isUnlocked && (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center text-[#F0C66A]"
                >
                  <PixelIcon name="lock" size={10} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
