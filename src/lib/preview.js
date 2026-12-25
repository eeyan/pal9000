// A preview shows weeks that aren't published yet, so that they can be looked
// over in place. The host sets CONTEXT; PAL_PREVIEW=1 does it on this machine.
export const preview = process.env.PAL_PREVIEW === '1' || process.env.CONTEXT === 'deploy-preview';
