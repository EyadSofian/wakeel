# Wakeelk Auth — Content and Asset Specification

## Approved layout
- Large split-screen rounded shell with left artwork/identity and right sign-in form.
- Exterior artwork and left interior artwork must align as one continuous visual scene, not two independent backgrounds.
- Original W SVG: must be loaded from existing repository `public/brand`; never trace or embed screenshot logo.
- Left top brand: W mark + وكيلك, with Wakeelk beneath as deliberate brand treatment.
- Left copy in English UI: **The AI Agent Platform for Your Business** / **Build, automate, and scale intelligent agents that get work done.**
- Right form: Welcome back; Sign in to your Wakeelk workspace; Email address; Password; Remember me; Forgot password?; Sign in; Or continue with; Google/Apple icon-only side by side; New to Wakeelk? Create an account.
- Arabic UI must switch every interface label into Arabic, with IBM Plex Sans Arabic. Only brand bilingual treatment is intentional.
- English: Plus Jakarta Sans. Brand colors: #FAFAFA #CDCDCF #939599 #2BCFCE #EC4D25.
- Dark mode: preserve artwork saturation, change the form surface/tokens, not invert the image.
- Glass treatment: near-opaque surfaces, low blur (or none), modest border and a single soft shadow. Do not add giant glow layers.
- Social icons: icon only; equal-sized buttons, clear focus, tooltips/accessible names, providers only if supported.
- Logo: NOT INCLUDED; the reference screenshot contains a generated approximation and must not be used for production logo.

## Files
- `reference/approved-direction-screenshot.png`: original chosen screenshot, for visual composition only; not production asset.
- `artwork/wakeelk-auth-artwork-master.png`: new separate high-resolution artwork (not a pixel-exact extraction).
- `artwork/wakeelk-auth-artwork.webp`: lighter-weight deployment artwork.
- `artwork/wakeelk-auth-artwork-light.webp`: slightly adjusted alternative, not a washed-out variant.
- `icons/google-g.svg`, `icons/apple-mark.svg`: vector icon candidates. Validate against official brand guidelines before production.
- `content.json`: English/Arabic copy and validation messaging.
- `auth-preview.html`: self-contained design reference, not a working authentication app.

## Important limitations
The original approved image contains form UI and text composited over the artwork. This new background is independently generated, NOT identical pixel-for-pixel to that image. Avoid claiming exact extraction. The preview intentionally uses a text label instead of a fabricated W logo.
