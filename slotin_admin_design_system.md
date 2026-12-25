---
name: "SlotIn Admin"
description: "Airy, lavender-tinted SaaS admin design system for SlotIn, a community sports and newcomer matching platform."
---

## Overview

SlotIn Admin is a calm, data-focused operations dashboard built for platform admins and community moderators. The visual direction pairs a very light lavender-white canvas with crisp white rounded cards, soft ambient shadows, and generous breathing room. Primary actions and active navigation states use vibrant violet-purple, while teal, coral, and soft orange serve as chart accents and semantic status indicators. Headings use deep navy for clear hierarchy and effortless scannability across high-density tables, charts, and moderation workflows.

## Colors

The palette anchors on violet-purple for primary actions and active navigation pills, paired with deep navy text (`#0B1C30`) on pure white cards (`#FFFFFF`) resting over a light lavender-tinted background (`#F5F4FB`). Teal, coral, and soft orange provide distinct, accessible chart series and status badge accents.

- **Primary (`#5300B7` / `#6D28D9`):** Used for primary CTA buttons, active sidebar pills, and highlighted chart bars.
- **Secondary Teal (`#006A61` / `#29A195`):** Used for positive trends, slot fill rates, and matching growth series.
- **Tertiary Orange (`#6F2D00` / `#EC6A06`) & Coral (`#BC0B3B` / `#FF516A`):** Used for warnings, pending approvals, and secondary chart segments.
- **Surfaces:** Light lavender-white page canvas (`#F8F9FF` / `#F5F4FB`) with elevated pure white cards (`#FFFFFF`).

```yaml
colors:
  primary-30: "#5B00C5"
  primary-40: "#7331DF"
  primary-50: "#8D51FA"
  primary-60: "#A476FF"
  primary-80: "#D3BBFF"
  primary-90: "#EBDDFF"
  primary-95: "#F7EDFF"
  secondary-40: "#006A61"
  secondary-50: "#00867B"
  secondary-60: "#29A195"
  secondary-90: "#89F5E7"
  secondary-95: "#B3FFF3"
  tertiary-50: "#C45600"
  tertiary-60: "#EC6A06"
  tertiary-90: "#FFDBCA"
  tertiary-95: "#FFEDE6"
  coral-50: "#E02F51"
  coral-60: "#FF516A"
  coral-90: "#FFDADB"
  coral-95: "#FFECEC"
  lavender-95: "#F5F4FB"
  neutral-30: "#38485D"
  neutral-40: "#505F76"
  neutral-50: "#68788F"
  neutral-80: "#B7C8E1"
  neutral-90: "#D3E4FE"
  neutral-95: "#EAF1FF"
  light:
    primary: "#5300B7"
    on-primary: "#FFFFFF"
    primary-container: "#6D28D9"
    on-primary-container: "#FFFFFF"
    secondary: "#006A61"
    on-secondary: "#FFFFFF"
    secondary-container: "#86F2E4"
    on-secondary-container: "#006F66"
    tertiary: "#6F2D00"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#943F00"
    on-tertiary-container: "#FFC2A4"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    coral: "#BC0B3B"
    on-coral: "#FFFFFF"
    coral-container: "#FFDADB"
    on-coral-container: "#40000D"
    background: "#F5F4FB"
    on-background: "#0B1C30"
    surface: "#F8F9FF"
    surface-dim: "#E5EEFF"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EFF4FF"
    surface-container: "#E5EEFF"
    surface-container-high: "#DCE9FF"
    surface-container-highest: "#D3E4FE"
    on-surface: "#0B1C30"
    surface-variant: "#E9DFF4"
    on-surface-variant: "#4A4455"
    outline: "#7B7486"
    outline-variant: "#E2DFF0"
    inverse-surface: "#213145"
    inverse-on-surface: "#EAF1FF"
    inverse-primary: "#D3BBFF"
  dark:
    primary: "#D3BBFF"
    on-primary: "#3F008D"
    primary-container: "#6D28D9"
    on-primary-container: "#DAC5FF"
    secondary: "#6BD8CB"
    on-secondary: "#003732"
    secondary-container: "#29A195"
    on-secondary-container: "#001D1A"
    tertiary: "#FFB690"
    on-tertiary: "#552100"
    tertiary-container: "#943F00"
    on-tertiary-container: "#FFC2A4"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    coral: "#FFB2B7"
    on-coral: "#67001B"
    coral-container: "#92002A"
    on-coral-container: "#FFDADB"
    background: "#031427"
    on-background: "#D3E4FE"
    surface: "#031427"
    surface-dim: "#031427"
    surface-bright: "#2A3A4F"
    surface-container-lowest: "#000F21"
    surface-container-low: "#0B1C30"
    surface-container: "#102034"
    surface-container-high: "#1B2B3F"
    surface-container-highest: "#26364A"
    on-surface: "#D3E4FE"
    surface-variant: "#4A4455"
    on-surface-variant: "#CCC3D7"
    outline: "#958DA1"
    outline-variant: "#4A4455"
    inverse-surface: "#D3E4FE"
    inverse-on-surface: "#213145"
    inverse-primary: "#7331DF"
```

## Typography

**Poppins** provides a modern, friendly geometric voice for page titles, KPI figures, and card headings, while **Lato** ensures crisp legibility across dense tables, form controls, and moderation notes. **Spline Sans Mono** is reserved for IDs, timestamps, and tabular telemetry.

```yaml
typography:
  display-lg:
    fontFamily: "Poppins"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Poppins"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Poppins"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Poppins"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Poppins"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Poppins"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-sm:
    fontFamily: "Poppins"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Lato"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Poppins"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Poppins"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Poppins"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The desktop-first layout (1440px target width) uses a persistent rounded left sidebar (240px wide), a fluid main workspace with 24px gutters, and an optional 320px right summary rail on the Dashboard overview. A strict 4px/8px spacing grid keeps cards, tables, and form controls aligned.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Depth is achieved primarily through **tonal separation** (pure white `#FFFFFF` cards over the `#F5F4FB` lavender-white canvas) paired with ultra-soft, wide-diffused ambient shadows (`0 8px 30px rgba(109, 40, 217, 0.05)`). Avoid heavy dark drop shadows or 1px hard borders on primary cards; use subtle hairline dividers (`outline-variant`) only inside data tables and dropdown menus.

## Shapes

Generous, friendly corner radii define the visual character: 16px to 20px on dashboard cards and sidebar containers, 12px on inner panels and inputs, and full pill radii on status badges, active navigation items, and primary action buttons where appropriate.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and unobtrusive. Hover states and tab switches respond in 120ms, while modals, side drawers, and chart tooltips ease in over 220ms.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is direct, friendly, and operational. Use sentence case for headings, menu items, and table headers. Label actions with clear verb-noun pairs (`Add Category`, `Approve Match`, `Export Report`). Format numbers with `tabular-nums`, Indian city names (`Thiruvananthapuram`, `Kochi`, `Kozhikode`), and concise relative timestamps (`12 mins ago`, `Today, 6:30 PM`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
