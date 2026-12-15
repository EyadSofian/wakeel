/** Build-time flags the Studio reads (Vite inlines them, so a production build folds them away). */
interface ImportMetaEnv {
  /** "true" in the screenshot review build: keeps the component gallery (router.tsx). */
  readonly VITE_STUDIO_REVIEW?: string;
}
