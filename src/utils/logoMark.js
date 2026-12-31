import logoMarkLight from '../../assets/brand/wisaw-mark.png'
import logoMarkDark from '../../assets/brand/wisaw-mark-dark.png'

// Theme-driven mark selection shared by every in-app logo surface: light
// surfaces carry the navy-tile badge, dark surfaces the bare transparent mark
// (the badge's navy field has no contrast on dark backgrounds).
export const getLogoMark = (isDark) => (isDark ? logoMarkDark : logoMarkLight)
