/**
 * The admin surface uses one small tone vocabulary for the side-nav group cards, panel headers and stat tiles. Each
 * tone is defined once in `styles/admin.css` as `--tone`, `--tone-ink`, `--tone-wash` and `--tone-border`.
 */
export const ADMIN_TONES = ['blue', 'green', 'amber', 'violet', 'teal', 'rose', 'slate', 'neutral'] as const;

export type AdminTone = (typeof ADMIN_TONES)[number];
