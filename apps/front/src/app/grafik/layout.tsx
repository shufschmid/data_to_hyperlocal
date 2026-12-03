// The vote graphics, outside the workspace: no AppShell, no login — the page
// is embedded in municipality portals and exported as PNG, and both are
// always LIGHT. The root layout follows the viewer's system colour scheme, so
// a dark OS would otherwise paint a dark page around the white SVG inside a
// portal's iframe. The wrapper re-scopes MUI's variables to the light scheme
// (`data-mui-color-scheme` is the theme's selector), and the style pins the
// page background behind it.

export default function GrafikLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-mui-color-scheme="light"
      style={{ background: '#ffffff', color: '#1d1d1b', colorScheme: 'light' }}
    >
      <style>{'html,body{background:#ffffff !important;color-scheme:light}'}</style>
      {children}
    </div>
  )
}
