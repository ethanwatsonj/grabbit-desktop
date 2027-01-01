import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Elevation,
  PALETTE_HUES,
  PALETTE_STEPS,
  Radius,
  SEMANTIC_COLORS,
  Spacing,
  Typography,
  type PaletteHue,
  type TypeStyle
} from '../design/tokens'
import { RabbitHopLoader, RabbitIcon } from '../design/RabbitHopLoader'
import { TagKindDropdown, TidyNameField } from '../design/TagControls'

type Appearance = 'system' | 'light' | 'dark'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ks-section">
      <h2 className="section-heading">{title}</h2>
      <hr className="divider" />
      <div className="ks-section__body">{children}</div>
    </section>
  )
}

function ColorSwatch({ name }: { name: string }) {
  return (
    <div className="ks-swatch">
      <div className="ks-swatch__chip" style={{ background: `var(--color-${name})` }} />
      <span className="ks-swatch__name">{name}</span>
    </div>
  )
}

function PaletteRow({ name }: { name: PaletteHue }) {
  return (
    <div className="ks-palette-row">
      <span className="ks-palette-row__label">{name[0].toUpperCase() + name.slice(1)}</span>
      <div className="ks-palette-row__ramp">
        {PALETTE_STEPS.map((step) => (
          <div key={step} className="ks-palette-row__cell" style={{ background: `var(--color-${name}-${step})` }}>
            {step === 500 ? <span className="ks-palette-row__solid">500</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function TypeRow({ style }: { style: TypeStyle }) {
  const token = Typography[style]
  const labels: Record<TypeStyle, string> = {
    caption: 'Caption',
    label: 'Label',
    body: 'Body',
    bodyEmphasized: 'Body Emphasized',
    title: 'Title',
    windowTitle: 'Window Title',
    panelTitle: 'Panel Title'
  }
  return (
    <div className="ks-type-row">
      <div className="ks-type-row__meta">
        <span className="ks-type-row__name">{labels[style]}</span>
        <span className="ks-type-row__spec">
          {token.size} pt · {token.label}
        </span>
      </div>
      <span
        style={{
          fontSize: token.size,
          fontWeight: token.weight,
          color: 'var(--color-foreground)'
        }}
      >
        The quick brown fox
      </span>
    </div>
  )
}

export function KitchenSinkPage({ embedded = false }: { embedded?: boolean }) {
  const [appearance, setAppearance] = useState<Appearance>('system')
  const [demoToggle, setDemoToggle] = useState(true)
  const [demoPicker, setDemoPicker] = useState('Small')
  const [tags, setTags] = useState([
    { id: '1', kind: 'project', name: 'Grabbit' },
    { id: '2', kind: 'custom', name: 'WIP' }
  ])
  const [aoLoading, setAoLoading] = useState(false)
  const [projectOptions, setProjectOptions] = useState(['Apple', 'Grabbit', 'Autumn'])
  const [committedProject, setCommittedProject] = useState('Apple')
  const [committedName, setCommittedName] = useState('autumn')
  const [suggestedProject, setSuggestedProject] = useState('Apple')
  const [suggestedName, setSuggestedName] = useState('Autumn Scene')
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('autumn')
  const [bulkName, setBulkName] = useState('autumn')

  useEffect(() => {
    const root = document.documentElement
    if (appearance === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', appearance)
    return () => root.removeAttribute('data-theme')
  }, [appearance])

  return (
    <div className={`kitchen-sink${embedded ? ' is-embedded' : ' app-surface'}`}>
      {embedded ? null : <div className="titlebar-drag kitchen-sink__drag" />}
      <div className="kitchen-sink__scroll">
        <header className="kitchen-sink__header">
          <div>
            {embedded ? null : <h1>Kitchen Sink</h1>}
            <p className="muted">Design tokens and reusable UI building blocks.</p>
          </div>
          <div className="ks-segmented titlebar-no-drag" role="group" aria-label="Appearance">
            {(['system', 'light', 'dark'] as Appearance[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={appearance === mode ? 'is-active' : ''}
                onClick={() => setAppearance(mode)}
              >
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </header>

        <Section title="Colors">
          {SEMANTIC_COLORS.map(({ group, names }) => (
            <div key={group}>
              <p className="ks-sublabel">{group}</p>
              <div className="ks-swatch-grid">
                {names.map((name) => (
                  <ColorSwatch key={name} name={name} />
                ))}
              </div>
            </div>
          ))}

          <p className="ks-sublabel" style={{ marginTop: Spacing.sm }}>
            Palette · 50 → 900
          </p>
          <div className="ks-palette-list">
            {PALETTE_HUES.map((name) => (
              <PaletteRow key={name} name={name} />
            ))}
          </div>

        </Section>

        <Section title="Typography">
          {(Object.keys(Typography) as TypeStyle[])
            .filter((k) => k !== 'windowTitle')
            .map((style) => (
              <TypeRow key={style} style={style} />
            ))}
        </Section>

        <Section title="Radius">
          <div className="ks-radius-row">
            {(
              [
                ['sm', Radius.sm],
                ['md', Radius.md],
                ['lg', Radius.lg],
                ['xl', Radius.xl]
              ] as const
            ).map(([name, r]) => (
              <div key={name} className="ks-radius-sample">
                <div style={{ borderRadius: r }} />
                <span>
                  {name} · {r}
                </span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Spacing">
          {(
            [
              ['xxs', Spacing.xxs],
              ['xs', Spacing.xs],
              ['xs-plus', Spacing.xsPlus],
              ['sm', Spacing.sm],
              ['sm-plus', Spacing.smPlus],
              ['md', Spacing.md],
              ['lg', Spacing.lg],
              ['xl', Spacing.xl],
              ['xxl', Spacing.xxl]
            ] as const
          ).map(([name, value]) => (
            <div key={name} className="ks-spacing-row">
              <span className="ks-spacing-row__name">{name}</span>
              <span className="ks-spacing-row__bar" style={{ width: value }} />
              <span className="muted">{value} pt</span>
            </div>
          ))}
        </Section>

        <Section title="Elevation">
          <div className="ks-elevation-row">
            {(
              [
                ['Panel', 'panel', Elevation.panel],
                ['Panel Raised', 'panelRaised', Elevation.panelRaised],
                ['Subtle', 'subtle', Elevation.subtle]
              ] as const
            ).map(([label, key, elev]) => (
              <div key={key} className="ks-elevation-card">
                <div
                  style={
                    {
                      boxShadow: `0 ${elev.y}px ${elev.radius}px rgba(0,0,0,${elev.opacity})`
                    } as CSSProperties
                  }
                />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Key Badges">
          <div className="ks-key-row">
            {['⌘', '7'].map((k) => (
              <span key={k} className="kbd">
                {k}
              </span>
            ))}
            <span className="muted" style={{ marginLeft: Spacing.sm, fontSize: 14, fontWeight: 500 }}>
              Show All
            </span>
          </div>
        </Section>

        <Section title="Meta Chips">
          <div className="ks-chip-row">
            <span className="meta-chip">
              <span className="meta-chip__label">Project</span>
              <span className="meta-chip__value">Grabbit</span>
            </span>
            <span className="meta-chip">
              <span className="meta-chip__label">Tag</span>
              <span className="meta-chip__value">Tidied</span>
            </span>
          </div>
        </Section>

        <Section title="Capture Tag Bar">
          <div className="tag-bar">
            {tags.map((tag) => (
              <span key={tag.id} className="tag-pill">
                <span className="tag-pill__kind">{tag.kind === 'project' ? 'Project' : 'Tag'}</span>
                <span>{tag.name}</span>
                <button
                  type="button"
                  className="tag-pill__x"
                  aria-label={`Remove ${tag.name}`}
                  onClick={() => setTags((t) => t.filter((x) => x.id !== tag.id))}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              className="tag-pill tag-pill--add"
              onClick={() =>
                setTags((t) => [
                  ...t,
                  { id: String(Date.now()), kind: 'custom', name: `Tag ${t.length + 1}` }
                ])
              }
            >
              + Add
            </button>
          </div>
        </Section>

        <Section title="Controls">
          <label className="ks-checkbox">
            <button
              type="button"
              className={`grabbit-checkbox ${demoToggle ? 'is-on' : ''}`}
              onClick={() => setDemoToggle((v) => !v)}
              aria-pressed={demoToggle}
            >
              {demoToggle ? '✓' : ''}
            </button>
            <span>Demo toggle</span>
          </label>

          <div className="ks-segmented" style={{ maxWidth: 320, marginTop: Spacing.md }}>
            {['Small', 'Medium', 'Large'].map((opt) => (
              <button
                key={opt}
                type="button"
                className={demoPicker === opt ? 'is-active' : ''}
                onClick={() => setDemoPicker(opt)}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="ks-btn-row" style={{ marginTop: Spacing.md }}>
            <button type="button" className="btn">
              Secondary
            </button>
            <button type="button" className="btn primary">
              Prominent
            </button>
            <button type="button" className="btn compact">
              Compact
            </button>
            <button type="button" className="btn">
              <RabbitIcon width={18} />
              Tidy
            </button>
            <button type="button" className="btn" disabled title="Tidying…">
              <RabbitHopLoader size="compact" isAnimating />
            </button>
          </div>
        </Section>

        <Section title="Toast">
          <div className="ks-btn-row">
            <button
              type="button"
              className="btn"
              onClick={() => void window.grabbit.kitchenSinkToast('Kitchen sink toast')}
            >
              Show message toast
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void window.grabbit.kitchenSinkToast('Moved to Grabbit', true)}
            >
              Show action toast
            </button>
          </div>
        </Section>

        <Section title="Library Path Controls">
          <p className="ks-sublabel">Committed path · TagKindDropdown + name cell</p>
          <div className="library-preview__row" style={{ maxWidth: 420 }}>
            <TagKindDropdown
              selected={committedProject}
              options={projectOptions}
              suggestedProjects={[suggestedProject, 'Grabbit']}
              onRemove={() => setCommittedProject('')}
              onSelect={setCommittedProject}
              onCreateNew={() => {
                const name = `Project ${projectOptions.length + 1}`
                setProjectOptions((opts) => [...opts, name])
                setCommittedProject(name)
              }}
            />
            <span className="library-slash">/</span>
            <div
              className={[
                'library-name-cell',
                renaming ? 'is-renaming' : 'is-editable',
                renaming && suggestedName !== committedName && suggestedName !== renameDraft.trim()
                  ? 'has-suggest'
                  : ''
              ]
                .filter(Boolean)
                .join(' ')}
              title={renaming ? undefined : 'Rename'}
              onClick={() => {
                if (renaming) return
                setRenameDraft(committedName)
                setRenaming(true)
              }}
            >
              {renaming ? (
                <>
                  <input
                    className="library-name-cell__input"
                    autoFocus
                    value={renameDraft}
                    spellCheck={false}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      const next = renameDraft.trim() || committedName
                      setCommittedName(next)
                      setRenaming(false)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        ;(e.target as HTMLInputElement).blur()
                      } else if (e.key === 'Escape') {
                        setRenaming(false)
                      }
                    }}
                  />
                  {suggestedName !== committedName && suggestedName !== renameDraft.trim() ? (
                    <div className="library-name-cell__suggest">
                      <span className="library-name-cell__suggest-label">Suggested</span>
                      <button
                        type="button"
                        className="library-name-cell__suggest-chip"
                        title={`Rename to ${suggestedName}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCommittedName(suggestedName)
                          setRenameDraft(suggestedName)
                          setRenaming(false)
                        }}
                      >
                        {suggestedName}
                      </button>
                    </div>
                  ) : null}
                </>
              ) : (
                <span className="library-name-cell__text">{committedName}</span>
              )}
            </div>
          </div>

          <p className="ks-sublabel" style={{ marginTop: Spacing.md }}>
            Bulk review · TagKindDropdown + name suggestion
          </p>
          <div className="library-preview__row" style={{ maxWidth: 420 }}>
            <TagKindDropdown
              selected={suggestedProject}
              options={projectOptions}
              suggestedProjects={[suggestedProject, 'Grabbit']}
              onRemove={() => setSuggestedProject('')}
              onSelect={setSuggestedProject}
              onCreateNew={() => {
                const name = `Project ${projectOptions.length + 1}`
                setProjectOptions((opts) => [...opts, name])
                setSuggestedProject(name)
              }}
            />
            <span className="library-slash">/</span>
            <TidyNameField
              value={bulkName}
              suggestedName={suggestedName}
              onCommit={setBulkName}
              onAccept={(name) => {
                setBulkName(name)
                setSuggestedName(name)
              }}
            />
          </div>

          <p className="ks-sublabel" style={{ marginTop: Spacing.md }}>
            Read-only / loading
          </p>
          <div className="library-preview__row" style={{ maxWidth: 420 }}>
            <TagKindDropdown
              selected=""
              options={projectOptions}
              isReadOnly
              onSelect={() => undefined}
              onCreateNew={() => undefined}
            />
            <span className="library-slash">/</span>
            <div className="library-name-cell is-secondary">
              <span className="library-name-cell__text">autumn</span>
            </div>
          </div>
        </Section>

        <Section title="Tidy">
          <button
            type="button"
            className="ks-ao-demo"
            disabled={aoLoading}
            onClick={() => {
              if (aoLoading) return
              setAoLoading(true)
              window.setTimeout(() => setAoLoading(false), 3000)
            }}
            title={aoLoading ? 'Tidying…' : 'Tidy'}
          >
            <span className="ks-ao-demo__inner">
              <span className="ks-ao-demo__slot">
                <RabbitHopLoader
                  size="button"
                  isAnimating={aoLoading}
                  width={aoLoading ? 28 : 28}
                  height={aoLoading ? 24 : (28 * 12) / 25}
                />
              </span>
              <span className="ks-ao-demo__label" style={{ opacity: aoLoading ? 0 : 1 }}>
                Tidy
              </span>
            </span>
          </button>
        </Section>
      </div>
    </div>
  )
}
