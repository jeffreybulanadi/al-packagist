# BC Fluent Design System — Copilot Instruction Reference

> **Purpose**: Feed this file to GitHub Copilot or any AI assistant to replicate the exact Microsoft Business Central (BC) Fluent Design style used in the Serialization 360 project. This covers React/Tailwind (web), WPF/XAML (desktop), architecture patterns, and every design token.

---

## Design Philosophy

This design system is based on **Microsoft's Fluent Design System** as implemented in **Business Central 365** — the "enterprise density" variant. Key principles:

- **Flat everything** — NO rounded corners, NO gradients, NO drop shadows
- **Navy-first brand** — Dark navy `#002050` as the primary accent (not generic blue)
- **Information density** — Compact spacing optimized for data-heavy business apps
- **Segoe UI everywhere** — Microsoft's system font for native feel
- **Column-bordered data grids** — Vertical separators between columns (BC signature)
- **FastTab sections** — Collapsible content sections with chevron indicators
- **Top action bars** — Ribbon-like toolbars above each page's content

---

## 1. Color Palette (Complete Token List)

### Primary
| Token | Hex | Usage |
|-------|-----|-------|
| `bc-navy` | `#002050` | Header bg, primary buttons, active tab indicator, input focus border |
| `bc-navy-hover` | `#001840` | Primary button hover state |
| `link-blue` | `#0078D4` | Edit buttons, icon buttons, links, "Add new line" text |

### Backgrounds
| Token | Hex | Usage |
|-------|-----|-------|
| `bg-base` | `#F2F2F2` | Main page/app background |
| `bg-card` | `#FFFFFF` | Cards, input fields, dropdown bg |
| `bg-fasttab` | `#F5F5F5` | FastTab headers, grid column headers, code blocks |
| `bg-actionbar` | `#FAFAFA` | Action bar ribbon, alternate grid rows |
| `bg-hover` | `#E8F0FE` | Grid row hover, icon button hover (light blue) |
| `bg-alt-row` | `#FAFAFA` | Even-indexed grid rows |

### Status / Accent
| Token | Hex | Usage |
|-------|-----|-------|
| `success-green` | `#107C10` | Success message text |
| `success-bg` | `#DFF6DD` | Success message container bg |
| `error-red` | `#A4262C` | Error text, delete button hover foreground |
| `error-bg` | `#FDE7E9` | Error message container bg, delete button hover bg |
| `warning-yellow` | `#9D5D00` | Warning text |
| `warning-bg` | `#FFF4CE` | Warning panel header bg |
| `warning-bg-inner` | `#FFFEF5` | Warning panel content bg |

### Text
| Token | Hex | Usage |
|-------|-----|-------|
| `text-primary` | `#333333` | Main body text, form labels, headers |
| `text-secondary` | `#666666` | Descriptions, secondary info, status text |
| `text-muted` | `#999999` | Placeholders, disabled text, muted icons |
| `text-white` | `#FFFFFF` | On navy backgrounds |

### Borders
| Token | Hex | Usage |
|-------|-----|-------|
| `border-primary` | `#D1D1D1` | Card borders, FastTab borders, section dividers |
| `border-grid` | `#C8C8C8` | Data grid outer borders |
| `border-subtle` | `#E5E5E5` | Grid row dividers, light cell separators |
| `border-input` | `#B3B3B3` | Text input borders, secondary button borders |

---

## 2. Typography

| Element | Size | Weight | Font | Color |
|---------|------|--------|------|-------|
| App title | 15px | SemiBold (600) | Segoe UI | White |
| Section headers | 13px | SemiBold (600) | Segoe UI | `#333` |
| Body text | 13px | Normal (400) | Segoe UI | `#333` |
| Grid column headers | 12px | SemiBold (600) | Segoe UI | `#333` |
| Labels (above inputs) | 12px | Normal (400) | Segoe UI | `#666` |
| Status/meta text | 12px | Normal (400) | Segoe UI | `#666` or `#999` |
| IDs / codes / GUIDs | 13px | Normal (400) | Consolas / monospace | `#666` |
| Buttons | 13px | Medium (500) | Segoe UI | White or `#333` |

---

## 3. Spacing & Layout Rules

### Global
- **No border-radius** on anything — all corners are sharp (0px)
- **No box-shadow** on cards or containers — flat design
- **No gradients** — solid colors only
- App header height: **48px**
- Max content width: **1200px** (centered with `mx-auto`)
- Page content padding: **20px horizontal, 12-16px vertical**
- Form max width: **900px** (3-col) or **600px** (2-col)

### Spacing Scale
| Tailwind | Pixels | Usage |
|----------|--------|-------|
| `gap-1` / `4px` | 4px | Icon gaps, tight spacing |
| `gap-2` / `8px` | 8px | Button groups, flex gaps |
| `gap-3` / `12px` | 12px | Form row gaps |
| `gap-x-8` / `32px` | 32px | Form column gaps |
| `px-2.5` | 10px | Input horizontal padding |
| `py-[6px]` | 6px | Input vertical padding |
| `px-4` | 16px | Section padding, button horizontal |
| `py-1.5` | 6px | Button vertical, grid cell vertical |
| `px-5` | 20px | Page content padding |
| `py-4` | 16px | FastTab content padding |

---

## 4. Component Patterns — React + Tailwind

### 4.1 App Shell

```
┌──────────────────────────────────────────────────────┐
│ 🛡 App Title                        Company Name     │ ← 48px, bg-[#002050]
├──────────────────────────────────────────────────────┤
│ Tab 1  │  Tab 2  │  Tab 3  │  Tab 4                 │ ← bg-white, border-b
├──────────────────────────────────────────────────────┤
│                                                      │
│   [Active Tab Content — max-w-[1200px] centered]     │ ← bg-[#F2F2F2]
│                                                      │
└──────────────────────────────────────────────────────┘
```

**Header:**
```jsx
<header className="bg-[#002050] text-white">
  <div className="max-w-[1200px] mx-auto px-5 h-[48px] flex items-center justify-between">
    <div className="flex items-center gap-3">
      <svg className="w-5 h-5 text-white/80">...</svg>
      <h1 className="text-[15px] font-semibold tracking-tight">App Title</h1>
    </div>
    <span className="text-[12px] text-white/50">Company Name</span>
  </div>
</header>
```

**Tab Navigation:**
```jsx
<nav className="bg-white border-b border-[#D1D1D1]">
  <div className="max-w-[1200px] mx-auto px-5 flex">
    {tabs.map(tab => (
      <button
        className={`px-5 py-2.5 text-[13px] font-medium border-b-2 transition-colors ${
          active === tab
            ? 'text-[#002050] border-[#002050]'
            : 'text-[#666] border-transparent hover:text-[#333] hover:border-[#999]'
        }`}
      >{tab}</button>
    ))}
  </div>
</nav>
```

### 4.2 FastTab (Collapsible Section)

```jsx
function FastTab({ title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-[#D1D1D1] bg-white">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-4 py-2 bg-[#F5F5F5] border-b border-[#D1D1D1] hover:bg-[#EBEBEB] transition-colors text-left"
      >
        <svg className={`w-3 h-3 text-[#333] transition-transform ${open ? 'rotate-90' : ''}`} fill="currentColor" viewBox="0 0 20 20">
          <path d="M6 4l8 6-8 6V4z" />
        </svg>
        <span className="text-[13px] font-semibold text-[#333]">{title}</span>
      </button>
      {open && <div className="px-5 py-4">{children}</div>}
    </div>
  );
}
```

### 4.3 Action Bar (Top Ribbon)

```jsx
<div className="bg-[#FAFAFA] border border-[#D1D1D1] px-4 py-2 flex items-center gap-2">
  {/* Primary button */}
  <button className="px-4 py-1.5 bg-[#002050] text-white text-[13px] font-medium hover:bg-[#001840] disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-2">
    <svg>...</svg> Action Name
  </button>
  {/* Secondary button */}
  <button className="px-4 py-1.5 bg-white text-[#333] text-[13px] border border-[#B3B3B3] hover:bg-[#F5F5F5] transition-colors">
    Cancel
  </button>
  {/* Status text */}
  <span className="text-[12px] text-[#666] ml-2">3 items selected</span>
</div>
```

### 4.4 Data Grid with Dropdown Rows (Document Lines Pattern)

This is the BC "document lines" pattern — used for adding items via dropdown per row:

```jsx
<div className="border border-[#C8C8C8]">
  {/* Column headers */}
  <div className="grid grid-cols-[minmax(0,1fr)_70px_90px_80px_36px] bg-[#F5F5F5] border-b border-[#C8C8C8]">
    <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Product Name</div>
    <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">ID</div>
    <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Type</div>
    <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Seats</div>
    <div className="px-1 py-1.5"></div>
  </div>

  {/* Data rows */}
  {lines.map((line, i) => (
    <div className={`grid grid-cols-[minmax(0,1fr)_70px_90px_80px_36px] ${
      i % 2 === 0 ? 'bg-white' : 'bg-[#FAFAFA]'
    } border-b border-[#E5E5E5] group hover:bg-[#E8F0FE]`}>
      {/* Dropdown cell */}
      <div className="border-r border-[#E5E5E5] px-1 py-0.5">
        <select className="w-full h-full px-2 py-1 text-[13px] text-[#333] bg-transparent border-0 focus:outline-none focus:bg-white cursor-pointer">
          <option value="">— select —</option>
          {items.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {/* Read-only text cells */}
      <div className="border-r border-[#E5E5E5] px-3 py-1.5 text-[13px] text-[#666] font-mono flex items-center">{line.id}</div>
      <div className="border-r border-[#E5E5E5] px-3 py-1.5 text-[13px] text-[#666] flex items-center">{line.type}</div>
      {/* Editable number cell */}
      <div className="border-r border-[#E5E5E5] px-1 py-0.5">
        <input type="number" className="w-full h-full px-2 py-1 text-[13px] text-right bg-transparent border-0 focus:outline-none focus:bg-white" />
      </div>
      {/* Delete button */}
      <div className="flex items-center justify-center">
        <button className="w-6 h-6 flex items-center justify-center text-[#999] hover:text-[#A4262C] hover:bg-[#FDE7E9] transition-colors">✕</button>
      </div>
    </div>
  ))}

  {/* Add new line */}
  <div className="border-t border-[#E5E5E5] bg-white">
    <button className="w-full px-3 py-1.5 text-left text-[12px] text-[#0078D4] hover:bg-[#E8F0FE] transition-colors flex items-center gap-1">
      + Add new line
    </button>
  </div>
</div>
```

### 4.5 CRUD Management Grid (List Page Pattern)

For master data pages (products, customers, etc.):

```jsx
{/* Grid header */}
<div className="grid grid-cols-[70px_minmax(0,1fr)_80px_110px_70px] bg-[#F5F5F5] border-b border-[#C8C8C8]">
  <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">ID</div>
  <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Name</div>
  <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Default</div>
  <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333] border-r border-[#D1D1D1]">Type</div>
  <div className="px-3 py-1.5 text-[12px] font-semibold text-[#333]">Actions</div>
</div>

{/* Data rows with actions */}
{items.map((item, i) => (
  <div className={`grid grid-cols-[70px_minmax(0,1fr)_80px_110px_70px] ${
    i % 2 === 0 ? 'bg-white' : 'bg-[#FAFAFA]'
  } border-b border-[#E5E5E5] hover:bg-[#E8F0FE] transition-colors`}>
    <div className="px-3 py-2 text-[13px] text-[#666] font-mono border-r border-[#E5E5E5]">{item.id}</div>
    <div className="px-3 py-2 text-[13px] text-[#333] font-medium border-r border-[#E5E5E5]">{item.name}</div>
    <div className="px-3 py-2 text-[13px] text-[#666] text-right border-r border-[#E5E5E5]">{item.qty}</div>
    <div className="px-3 py-2 text-[12px] text-[#666] border-r border-[#E5E5E5]">{item.type}</div>
    <div className="px-2 py-1 flex items-center gap-1">
      {/* Edit icon */}
      <button className="p-1 text-[#0078D4] hover:bg-[#E8F0FE] transition-colors">✏</button>
      {/* Delete icon */}
      <button className="p-1 text-[#999] hover:text-[#A4262C] hover:bg-[#FDE7E9] transition-colors">✕</button>
    </div>
  </div>
))}

{/* Empty state */}
{items.length === 0 && (
  <div className="px-4 py-6 text-center text-[13px] text-[#999] bg-white">
    No items found. Click "Add" to create one.
  </div>
)}
```

### 4.6 Form Fields

**Shared Input Class (reuse for all inputs):**
```typescript
const inputClass = "w-full px-2.5 py-[6px] bg-white border border-[#B3B3B3] text-[13px] text-[#333] focus:outline-none focus:border-[#002050] focus:shadow-[0_0_0_1px_#002050] transition-all";
```

**Form Layout:**
```jsx
{/* 3-column form */}
<div className="grid grid-cols-3 gap-x-8 gap-y-3 max-w-[900px]">
  <div>
    <label className="block text-[12px] text-[#666] mb-0.5">Field Label</label>
    <input type="text" className={inputClass} />
  </div>
  <div>
    <label className="block text-[12px] text-[#666] mb-0.5">Date Field</label>
    <input type="date" className={inputClass} />
  </div>
  <div>
    <label className="block text-[12px] text-[#666] mb-0.5">Dropdown</label>
    <select className={inputClass}>
      <option value="">— select —</option>
    </select>
  </div>
</div>

{/* 2-column form (for edit forms) */}
<div className="grid grid-cols-2 gap-x-8 gap-y-3 max-w-[600px]">
  ...fields...
</div>
```

**Edit Form Card:**
```jsx
<div className="border border-[#D1D1D1] border-t-0 bg-white">
  <div className="bg-[#F5F5F5] border-b border-[#D1D1D1] px-4 py-2">
    <span className="text-[13px] font-semibold text-[#333]">New Item</span>
  </div>
  <div className="px-5 py-4">
    {/* form fields grid here */}
  </div>
</div>
```

### 4.7 Message Boxes

```jsx
{/* Error */}
<div className="bg-[#FDE7E9] border border-[#D1D1D1] px-4 py-2">
  <span className="text-[13px] text-[#A4262C]">{error}</span>
</div>

{/* Success */}
<div className="bg-[#DFF6DD] border border-[#D1D1D1] px-4 py-2">
  <span className="text-[13px] text-[#107C10]">{message}</span>
</div>

{/* Warning panel */}
<div className="border border-[#D1D1D1]">
  <div className="bg-[#FFF4CE] border-b border-[#D1D1D1] px-4 py-2">
    <span className="text-[13px] font-semibold text-[#333]">⚠ Warning Title</span>
  </div>
  <div className="bg-[#FFFEF5] px-5 py-3">
    <p className="text-[13px] text-[#666] leading-relaxed">Warning detail text.</p>
  </div>
</div>
```

### 4.8 Loading States

```jsx
{/* Button with loading spinner */}
<button disabled className="... flex items-center gap-2">
  <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
  </svg>
  Processing...
</button>
```

---

## 5. Component Patterns — WPF / XAML

### 5.1 Color & Brush Resources (paste into App.xaml)

```xml
<Application.Resources>
    <!-- Colors -->
    <Color x:Key="BcNavy">#002050</Color>
    <Color x:Key="BcNavyHover">#001840</Color>
    <Color x:Key="BgBase">#F2F2F2</Color>
    <Color x:Key="BgCard">#FFFFFF</Color>
    <Color x:Key="BgFastTab">#F5F5F5</Color>
    <Color x:Key="BgActionBar">#FAFAFA</Color>
    <Color x:Key="BgHover">#E8F0FE</Color>
    <Color x:Key="BgAltRow">#FAFAFA</Color>
    <Color x:Key="AccentGreen">#107C10</Color>
    <Color x:Key="AccentRed">#A4262C</Color>
    <Color x:Key="AccentYellow">#9D5D00</Color>
    <Color x:Key="LinkBlue">#0078D4</Color>
    <Color x:Key="TextPrimary">#333333</Color>
    <Color x:Key="TextSecondary">#666666</Color>
    <Color x:Key="TextMuted">#999999</Color>
    <Color x:Key="BorderColor">#D1D1D1</Color>
    <Color x:Key="BorderGrid">#C8C8C8</Color>
    <Color x:Key="BorderSubtle">#E5E5E5</Color>
    <Color x:Key="InputBorder">#B3B3B3</Color>
    <Color x:Key="ErrorBg">#FDE7E9</Color>
    <Color x:Key="SuccessBg">#DFF6DD</Color>
    <Color x:Key="WarningBg">#FFF4CE</Color>

    <!-- Brushes -->
    <SolidColorBrush x:Key="BcNavyBrush" Color="{StaticResource BcNavy}"/>
    <SolidColorBrush x:Key="BcNavyHoverBrush" Color="{StaticResource BcNavyHover}"/>
    <SolidColorBrush x:Key="BgBaseBrush" Color="{StaticResource BgBase}"/>
    <SolidColorBrush x:Key="BgCardBrush" Color="{StaticResource BgCard}"/>
    <SolidColorBrush x:Key="BgFastTabBrush" Color="{StaticResource BgFastTab}"/>
    <SolidColorBrush x:Key="BgActionBarBrush" Color="{StaticResource BgActionBar}"/>
    <SolidColorBrush x:Key="BgHoverBrush" Color="{StaticResource BgHover}"/>
    <SolidColorBrush x:Key="BgAltRowBrush" Color="{StaticResource BgAltRow}"/>
    <SolidColorBrush x:Key="AccentGreenBrush" Color="{StaticResource AccentGreen}"/>
    <SolidColorBrush x:Key="AccentRedBrush" Color="{StaticResource AccentRed}"/>
    <SolidColorBrush x:Key="AccentYellowBrush" Color="{StaticResource AccentYellow}"/>
    <SolidColorBrush x:Key="LinkBlueBrush" Color="{StaticResource LinkBlue}"/>
    <SolidColorBrush x:Key="TextPrimaryBrush" Color="{StaticResource TextPrimary}"/>
    <SolidColorBrush x:Key="TextSecondaryBrush" Color="{StaticResource TextSecondary}"/>
    <SolidColorBrush x:Key="TextMutedBrush" Color="{StaticResource TextMuted}"/>
    <SolidColorBrush x:Key="BorderBrush" Color="{StaticResource BorderColor}"/>
    <SolidColorBrush x:Key="BorderGridBrush" Color="{StaticResource BorderGrid}"/>
    <SolidColorBrush x:Key="BorderSubtleBrush" Color="{StaticResource BorderSubtle}"/>
    <SolidColorBrush x:Key="InputBorderBrush" Color="{StaticResource InputBorder}"/>
    <SolidColorBrush x:Key="ErrorBgBrush" Color="{StaticResource ErrorBg}"/>
    <SolidColorBrush x:Key="SuccessBgBrush" Color="{StaticResource SuccessBg}"/>
    <SolidColorBrush x:Key="WarningBgBrush" Color="{StaticResource WarningBg}"/>
</Application.Resources>
```

### 5.2 WPF Style Definitions

**BcTextBox** — Flat input with navy focus border:
```xml
<Style x:Key="BcTextBox" TargetType="TextBox">
    <Setter Property="Background" Value="White"/>
    <Setter Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="BorderBrush" Value="{StaticResource InputBorderBrush}"/>
    <Setter Property="BorderThickness" Value="1"/>
    <Setter Property="Padding" Value="8,5"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
    <Setter Property="CaretBrush" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="SelectionBrush" Value="{StaticResource BcNavyBrush}"/>
    <Setter Property="Template">
        <Setter.Value>
            <ControlTemplate TargetType="TextBox">
                <Border x:Name="bd" Background="{TemplateBinding Background}"
                        BorderBrush="{TemplateBinding BorderBrush}"
                        BorderThickness="{TemplateBinding BorderThickness}">
                    <ScrollViewer x:Name="PART_ContentHost" Margin="0"/>
                </Border>
                <ControlTemplate.Triggers>
                    <Trigger Property="IsFocused" Value="True">
                        <Setter TargetName="bd" Property="BorderBrush" Value="{StaticResource BcNavyBrush}"/>
                        <Setter TargetName="bd" Property="BorderThickness" Value="2"/>
                    </Trigger>
                </ControlTemplate.Triggers>
            </ControlTemplate>
        </Setter.Value>
    </Setter>
</Style>
```

**BcPrimaryButton** — Navy flat button:
```xml
<Style x:Key="BcPrimaryButton" TargetType="Button">
    <Setter Property="Background" Value="{StaticResource BcNavyBrush}"/>
    <Setter Property="Foreground" Value="White"/>
    <Setter Property="BorderThickness" Value="0"/>
    <Setter Property="Padding" Value="16,6"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontWeight" Value="Medium"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
    <Setter Property="Cursor" Value="Hand"/>
    <Setter Property="Template">
        <Setter.Value>
            <ControlTemplate TargetType="Button">
                <Border x:Name="bd" Background="{TemplateBinding Background}" Padding="{TemplateBinding Padding}">
                    <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                </Border>
                <ControlTemplate.Triggers>
                    <Trigger Property="IsMouseOver" Value="True">
                        <Setter TargetName="bd" Property="Background" Value="{StaticResource BcNavyHoverBrush}"/>
                    </Trigger>
                    <Trigger Property="IsEnabled" Value="False">
                        <Setter Property="Opacity" Value="0.4"/>
                    </Trigger>
                </ControlTemplate.Triggers>
            </ControlTemplate>
        </Setter.Value>
    </Setter>
</Style>
```

**BcSecondaryButton** — White bordered flat button:
```xml
<Style x:Key="BcSecondaryButton" TargetType="Button">
    <Setter Property="Background" Value="White"/>
    <Setter Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="BorderThickness" Value="1"/>
    <Setter Property="BorderBrush" Value="{StaticResource InputBorderBrush}"/>
    <Setter Property="Padding" Value="16,6"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
    <Setter Property="Cursor" Value="Hand"/>
    <Setter Property="Template">
        <Setter.Value>
            <ControlTemplate TargetType="Button">
                <Border x:Name="bd" Background="{TemplateBinding Background}"
                        BorderBrush="{TemplateBinding BorderBrush}"
                        BorderThickness="{TemplateBinding BorderThickness}"
                        Padding="{TemplateBinding Padding}">
                    <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                </Border>
                <ControlTemplate.Triggers>
                    <Trigger Property="IsMouseOver" Value="True">
                        <Setter TargetName="bd" Property="Background" Value="{StaticResource BgFastTabBrush}"/>
                    </Trigger>
                    <Trigger Property="IsEnabled" Value="False">
                        <Setter Property="Opacity" Value="0.4"/>
                    </Trigger>
                </ControlTemplate.Triggers>
            </ControlTemplate>
        </Setter.Value>
    </Setter>
</Style>
```

**BcIconButton** — Transparent link-style button:
```xml
<Style x:Key="BcIconButton" TargetType="Button">
    <Setter Property="Background" Value="Transparent"/>
    <Setter Property="Foreground" Value="{StaticResource LinkBlueBrush}"/>
    <Setter Property="BorderThickness" Value="0"/>
    <Setter Property="Padding" Value="4,3"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="Cursor" Value="Hand"/>
    <Setter Property="Template">
        <Setter.Value>
            <ControlTemplate TargetType="Button">
                <Border x:Name="bd" Background="{TemplateBinding Background}" Padding="{TemplateBinding Padding}">
                    <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
                </Border>
                <ControlTemplate.Triggers>
                    <Trigger Property="IsMouseOver" Value="True">
                        <Setter TargetName="bd" Property="Background" Value="{StaticResource BgHoverBrush}"/>
                    </Trigger>
                </ControlTemplate.Triggers>
            </ControlTemplate>
        </Setter.Value>
    </Setter>
</Style>
```

**BcDangerIconButton** — Muted icon that turns red on hover:
```xml
<Style x:Key="BcDangerIconButton" TargetType="Button" BasedOn="{StaticResource BcIconButton}">
    <Setter Property="Foreground" Value="{StaticResource TextMutedBrush}"/>
    <Style.Triggers>
        <Trigger Property="IsMouseOver" Value="True">
            <Setter Property="Foreground" Value="{StaticResource AccentRedBrush}"/>
        </Trigger>
    </Style.Triggers>
</Style>
```

**BcComboBox, BcCheckBox, BcDatePicker** — Simple flat styles:
```xml
<Style x:Key="BcComboBox" TargetType="ComboBox">
    <Setter Property="Background" Value="White"/>
    <Setter Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="BorderBrush" Value="{StaticResource InputBorderBrush}"/>
    <Setter Property="BorderThickness" Value="1"/>
    <Setter Property="Padding" Value="8,5"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
</Style>

<Style x:Key="BcCheckBox" TargetType="CheckBox">
    <Setter Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
    <Setter Property="Cursor" Value="Hand"/>
</Style>

<Style x:Key="BcDatePicker" TargetType="DatePicker">
    <Setter Property="Background" Value="White"/>
    <Setter Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
    <Setter Property="BorderBrush" Value="{StaticResource InputBorderBrush}"/>
    <Setter Property="FontSize" Value="13"/>
    <Setter Property="FontFamily" Value="Segoe UI"/>
    <Setter Property="Padding" Value="6,4"/>
</Style>
```

### 5.3 WPF Layout Structure

```xml
<!-- Main window grid -->
<Grid>
    <Grid.RowDefinitions>
        <RowDefinition Height="48"/>     <!-- Header -->
        <RowDefinition Height="Auto"/>   <!-- Tab nav -->
        <RowDefinition Height="*"/>      <!-- Content -->
        <RowDefinition Height="Auto"/>   <!-- Status bar -->
    </Grid.RowDefinitions>

    <!-- Header -->
    <Border Grid.Row="0" Background="{StaticResource BcNavyBrush}">
        <DockPanel Margin="20,0">
            <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                <TextBlock Text="🛡" FontSize="16" Foreground="White" Opacity="0.8" Margin="0,0,8,0"/>
                <TextBlock Text="App Title" FontSize="15" FontWeight="SemiBold" Foreground="White"/>
            </StackPanel>
            <TextBlock Text="Company" FontSize="12" Foreground="White" Opacity="0.5"
                       DockPanel.Dock="Right" HorizontalAlignment="Right" VerticalAlignment="Center"/>
        </DockPanel>
    </Border>

    <!-- Tab navigation (RadioButtons with bottom border indicator) -->
    <Border Grid.Row="1" Background="White" BorderBrush="{StaticResource BorderBrush}" BorderThickness="0,0,0,1">
        <StackPanel Orientation="Horizontal" Margin="16,0,0,0">
            <RadioButton x:Name="Tab1" GroupName="Tabs" IsChecked="True" Cursor="Hand">
                <RadioButton.Template>
                    <ControlTemplate TargetType="RadioButton">
                        <Border x:Name="bd" Padding="16,8" Background="Transparent"
                                BorderThickness="0,0,0,2" BorderBrush="Transparent">
                            <TextBlock x:Name="txt" Text="Tab Name" FontSize="13" FontWeight="Medium"
                                       Foreground="{StaticResource TextSecondaryBrush}"/>
                        </Border>
                        <ControlTemplate.Triggers>
                            <Trigger Property="IsChecked" Value="True">
                                <Setter TargetName="bd" Property="BorderBrush" Value="{StaticResource BcNavyBrush}"/>
                                <Setter TargetName="txt" Property="Foreground" Value="{StaticResource BcNavyBrush}"/>
                            </Trigger>
                            <Trigger Property="IsMouseOver" Value="True">
                                <Setter TargetName="txt" Property="Foreground" Value="{StaticResource TextPrimaryBrush}"/>
                            </Trigger>
                        </ControlTemplate.Triggers>
                    </ControlTemplate>
                </RadioButton.Template>
            </RadioButton>
            <!-- Repeat for each tab -->
        </StackPanel>
    </Border>

    <!-- Content pages (toggle visibility by tab) -->
    <ScrollViewer Grid.Row="2" Padding="20,12"
                  Visibility="{Binding IsChecked, ElementName=Tab1, Converter={StaticResource BoolToVis}}">
        <StackPanel MaxWidth="900">
            <!-- Page content here -->
        </StackPanel>
    </ScrollViewer>

    <!-- Status bar -->
    <Border Grid.Row="3" Background="White" BorderBrush="{StaticResource BorderBrush}" BorderThickness="0,1,0,0" Padding="20,6">
        <TextBlock Text="{Binding StatusMessage}" FontSize="12"
                   Foreground="{Binding StatusColor, Converter={StaticResource StringToBrush}}"/>
    </Border>
</Grid>
```

### 5.4 WPF Data Grid with ComboBox Rows

```xml
<!-- Column headers -->
<Grid Background="{StaticResource BgFastTabBrush}">
    <Grid.ColumnDefinitions>
        <ColumnDefinition Width="*"/>
        <ColumnDefinition Width="70"/>
        <ColumnDefinition Width="90"/>
        <ColumnDefinition Width="80"/>
        <ColumnDefinition Width="36"/>
    </Grid.ColumnDefinitions>
    <Border BorderBrush="{StaticResource BorderBrush}" BorderThickness="0,0,1,1" Padding="8,5">
        <TextBlock Text="Name" FontSize="12" FontWeight="SemiBold"/>
    </Border>
    <!-- Repeat for each column -->
</Grid>

<!-- Row template -->
<ItemsControl ItemsSource="{Binding Lines}">
    <ItemsControl.ItemTemplate>
        <DataTemplate>
            <Grid>
                <Grid.ColumnDefinitions>
                    <!-- Same as headers -->
                </Grid.ColumnDefinitions>
                <Border BorderBrush="{StaticResource BorderSubtleBrush}" BorderThickness="0,0,1,1" Padding="2,2">
                    <ComboBox Style="{StaticResource BcComboBox}" FontSize="13"
                              ItemsSource="{Binding AvailableItems}"
                              SelectedItem="{Binding SelectedItem}"
                              DisplayMemberPath="Name"/>
                </Border>
                <!-- Read-only cells -->
                <Border Grid.Column="1" BorderBrush="{StaticResource BorderSubtleBrush}" BorderThickness="0,0,1,1" Padding="8,6">
                    <TextBlock Text="{Binding ItemId}" FontSize="13" FontFamily="Consolas"
                               Foreground="{StaticResource TextSecondaryBrush}"/>
                </Border>
                <!-- Editable cell -->
                <Border Grid.Column="3" BorderBrush="{StaticResource BorderSubtleBrush}" BorderThickness="0,0,1,1" Padding="4,3">
                    <TextBox Style="{StaticResource BcTextBox}" Padding="4,2"
                             Text="{Binding Quantity, UpdateSourceTrigger=PropertyChanged}"
                             IsEnabled="{Binding HasItem}" TextAlignment="Right"/>
                </Border>
                <!-- Delete button -->
                <Border Grid.Column="4" BorderBrush="{StaticResource BorderSubtleBrush}" BorderThickness="0,0,0,1">
                    <Button Style="{StaticResource BcDangerIconButton}" Content="✕"
                            Command="{Binding DataContext.RemoveLineCommand, RelativeSource={RelativeSource AncestorType=ItemsControl}}"
                            CommandParameter="{Binding}"/>
                </Border>
            </Grid>
        </DataTemplate>
    </ItemsControl.ItemTemplate>
</ItemsControl>

<!-- Add line button -->
<Border Background="White">
    <Button Style="{StaticResource BcIconButton}" Content="＋ Add new line"
            FontSize="12" HorizontalAlignment="Left" Margin="8,4"
            Command="{Binding AddLineCommand}"/>
</Border>
```

---

## 6. Architecture Pattern (Full Stack)

### Recommended Stack
| Layer | Web App | Desktop App |
|-------|---------|-------------|
| Frontend | React + Vite + TypeScript + Tailwind | WPF (.NET 9, net9.0-windows) |
| Backend | .NET 9 Web API | Direct service calls (no API) |
| Shared | Core library (.NET class library) | Same Core library |
| Database | SQLite via EF Core | Same SQLite DB |
| Pattern | REST API + fetch | MVVM + ObservableCollection |

### Project Structure
```
Solution/
├── AppName.Core/              ← Shared library (class library, net9.0)
│   ├── Models/                ← Entities, DTOs, request models
│   ├── Data/                  ← AppDbContext (EF Core + SQLite)
│   └── Services/              ← Business logic services
├── AppName.Api/               ← Web API (net9.0)
│   ├── Controllers/           ← REST controllers
│   └── Program.cs             ← DI, middleware
├── AppName.Desktop/           ← WPF desktop (net9.0-windows)
│   ├── App.xaml               ← Styles + resources
│   ├── MainWindow.xaml        ← Layout + pages
│   ├── ViewModels/            ← MVVM ViewModels
│   └── Converters/            ← Value converters
└── frontend/                  ← React app (Vite)
    ├── src/
    │   ├── App.tsx            ← Shell + tab navigation
    │   ├── components/        ← Page components
    │   ├── services/api.ts    ← API calls
    │   └── types/             ← TypeScript interfaces
    ├── tailwind.config.js
    └── vite.config.ts         ← Proxy /api → backend
```

### Shared Database Location
```
%LOCALAPPDATA%\AppName\appname.db     ← SQLite database
%LOCALAPPDATA%\AppName\Keys\          ← Any keys/certs
```

### Vite Proxy Config (for dev)
```typescript
// vite.config.ts
export default defineConfig({
  server: {
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true }
    }
  }
});
```

---

## 7. Quick Reference — Do's and Don'ts

### ✅ DO
- Use `#002050` navy as the primary brand color everywhere
- Keep all corners sharp (border-radius: 0)
- Use `border-r border-[#D1D1D1]` between grid columns (BC signature)
- Use alternating row colors: white / `#FAFAFA`
- Use Segoe UI font throughout
- Use 13px as the base text size
- Use 12px for labels and secondary text
- Put action buttons in a top action bar, not inline
- Use FastTabs for grouping form sections
- Use the "document lines" pattern (dropdown per row) for transactional data

### ❌ DON'T
- Don't add rounded corners to anything
- Don't use drop shadows on cards or containers
- Don't use gradients
- Don't use bright/saturated colors — keep it muted and professional
- Don't use large font sizes — BC is dense, max 15px for titles
- Don't put action buttons at the bottom of forms
- Don't use sidebar navigation — use top tab navigation
- Don't use card-based layouts with spacing between cards — use flat bordered sections

---

## 8. Adapting for Other App Types

### Point of Sale
- **Cart = Document Lines pattern** (dropdown/search + qty + price + delete)
- **Products = CRUD Management Grid** (with barcode, price, stock columns)
- **Customers = CRUD Management Grid** (with name, email, phone)
- **Transactions = Read-only Data Grid** (with date, total, status)
- **Dashboard = FastTab sections** (Today's Sales, Recent Orders, Low Stock)

### Inventory Management
- **Items = CRUD Grid** with columns: SKU, Name, Category, Qty, Reorder Level
- **Stock Adjustments = Document Lines** (item dropdown + qty adjustment + reason)
- **Warehouses = CRUD Grid** (code, name, location)

### CRM / Customer Portal
- **Contacts = CRUD Grid** with columns: Name, Company, Email, Phone, Actions
- **Deals = Document Lines** (contact dropdown + product + value + stage)
- **Activities = Timeline view** using FastTab sections by date

The key insight: **every business app is just combinations of CRUD grids, document-lines forms, and FastTab detail pages** — all using the same design tokens above.
