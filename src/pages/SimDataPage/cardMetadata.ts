import UMDatabaseWrapper from '../../data/UMDatabaseWrapper';
import type { Card } from './types';

// Historical teams can contain outfits absent from the current simulation's summary.
export function resolveCardMetadata(cards: Record<number, Card>, cardId: number): Card {
    if (cards[cardId]) return cards[cardId];
    const chara = Math.floor(cardId / 100);
    return {
        chara,
        name: UMDatabaseWrapper.charas[chara]?.name ?? `Uma ${chara}`,
        outfit: (UMDatabaseWrapper.cards[cardId]?.name ?? '').replace(/^\[|\]$/g, ''),
    };
}
