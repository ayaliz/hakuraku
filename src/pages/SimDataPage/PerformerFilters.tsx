import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getCharaIcon } from '../MultiRacePage/components/WinDistributionCharts/utils';
import { useStrategyColors } from './components';
import type { Card, Pair, Requirement, TeamMatcher } from './types';
import {
    buildPerformerFilterOptions,
    legacyFilterOption,
    matcherKey,
    matchersFromRequirement,
    requirementFromMatchers,
    type FilterOption,
} from './performerFilterModel';
import PerformerFilterDetails from './PerformerFilterDetails';
import type { BuildDetailFilter, LobbyEditorCatalog } from './types';

function OptionPortrait({ option, color, compact = false }: { option?: FilterOption; color: string; compact?: boolean }) {
    const icon = option?.cardId ? getCharaIcon(`${option.charaId}_${option.cardId}`) : null;
    return <span className={`sim-filter-option-portrait${compact ? ' is-compact' : ''}`} style={{ borderColor: color }}>
        {icon ? <img src={icon} alt="" onError={event => { event.currentTarget.style.display = 'none'; }} /> : <span>Any</span>}
    </span>;
}

function CompactFilterRow({ label, context, tone, values, options, cards, emptyText, details = [], onEditDetails, onChange }: {
    label: string;
    context: string;
    tone: 'allow' | 'hide';
    values: TeamMatcher[];
    options: FilterOption[];
    cards: Record<number, Card>;
    emptyText: string;
    details?: BuildDetailFilter[];
    onEditDetails?: () => void;
    onChange: (values: TeamMatcher[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const summaryRef = useRef<HTMLSpanElement>(null);
    const measurementRef = useRef<HTMLSpanElement>(null);
    const overflowRef = useRef<HTMLSpanElement>(null);
    const [visibleCount, setVisibleCount] = useState(values.length);
    const colors = useStrategyColors();
    const byKey = useMemo(() => new Map(options.map(option => [option.key, option])), [options]);
    const selectedKeys = useMemo(() => new Set(values.map(value => matcherKey(value))), [values]);
    const normalizedSearch = search.trim().toLowerCase();
    const matches = options.filter(option => !normalizedSearch || option.search.includes(normalizedSearch));
    const visible = matches.slice(0, 160);

    useEffect(() => {
        if (!open) return;
        inputRef.current?.focus();
        const close = (event: MouseEvent) => {
            if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [open]);
    useEffect(() => { if (!open) setSearch(''); }, [open]);

    useLayoutEffect(() => {
        const summary = summaryRef.current;
        const measurement = measurementRef.current;
        const overflow = overflowRef.current;
        if (!summary || !measurement || !overflow) return;
        const pills = Array.from(measurement.querySelectorAll<HTMLElement>('.sim-filter-summary-token'));
        const measure = () => {
            const width = summary.getBoundingClientRect().width;
            if (width <= 0) return;
            const gap = parseFloat(getComputedStyle(summary).columnGap) || 0;
            let used = 0;
            let count = 0;
            pills.forEach((pill, index) => {
                used += pill.getBoundingClientRect().width + (index ? gap : 0);
                const remaining = pills.length - index - 1;
                overflow.textContent = `+${remaining}`;
                const extra = remaining ? gap + overflow.getBoundingClientRect().width : 0;
                if (used + extra <= width) count = index + 1;
            });
            // Keep the first pill removable even when its label needs truncation.
            setVisibleCount(Math.max(1, count));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(summary);
        pills.forEach(pill => observer.observe(pill));
        return () => observer.disconnect();
    }, [values, byKey, cards]);

    const toggle = (option: FilterOption) => {
        if (selectedKeys.has(option.key)) onChange(values.filter(value => matcherKey(value) !== option.key));
        else onChange([...values, option.matcher]);
    };

    const renderToken = (value: TeamMatcher, index: number, measuring = false) => {
        const option = byKey.get(matcherKey(value) ?? '') ?? legacyFilterOption(value, cards);
        const color = colors[value.style ?? 0] ?? '#718096';
        const name = option ? `${option.name} - ${option.detail}` : 'Custom filter';
        return <span className="sim-filter-summary-token" key={`${matcherKey(value) ?? 'custom'}-${index}`} title={name}>
            <OptionPortrait option={option} color={color} compact />
            <span className="sim-filter-summary-label">{name}</span>
            {measuring ? <span className="sim-filter-summary-remove">×</span> :
                <button type="button" className="sim-filter-summary-remove" aria-label={`Remove ${name} from ${label.toLowerCase()} filters for ${context.toLowerCase()}`} title={`Remove ${name}`} onClick={() => onChange(values.filter((_, valueIndex) => valueIndex !== index))}>
                    <span aria-hidden="true">×</span>
                </button>}
        </span>;
    };
    const hiddenCount = Math.max(0, values.length - visibleCount);

    return <div className={`sim-compact-filter-row is-${tone}${open ? ' is-open' : ''}${onEditDetails ? ' has-details-control' : ''}`} ref={ref} onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
    }}>
        {onEditDetails && <button type="button" className={`sim-filter-details-trigger${details.length ? ' is-active' : ''}`} onClick={onEditDetails}>Filter options{details.length ? <span>{details.length}</span> : null}</button>}
        <div className="sim-compact-filter-control">
            <button type="button" className="sim-compact-filter-trigger" aria-label={`Edit ${label.toLowerCase()} filters for ${context.toLowerCase()}`} aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen(value => !value)}>
                <span className="sim-compact-filter-kind"><span aria-hidden="true">{tone === 'allow' ? '+' : '−'}</span><strong>{label}</strong><small>{context}</small></span>
                <span aria-hidden="true" />
            </button>
            {/* Keep removal buttons beside the picker button, not nested inside it. */}
            <span className={`sim-compact-filter-summary${values.length ? '' : ' is-empty'}`} ref={summaryRef}>
                {values.length ? <>
                    {values.slice(0, visibleCount).map((value, index) => renderToken(value, index))}
                    {hiddenCount > 0 && <span className="sim-filter-more-count">+{hiddenCount}</span>}
                    <span className="sim-filter-summary-measure" ref={measurementRef} aria-hidden="true">
                        {values.map((value, index) => renderToken(value, index, true))}
                        <span className="sim-filter-more-count" ref={overflowRef}>+{values.length}</span>
                    </span>
                </> : emptyText}
            </span>
        </div>
        {open && <div className="sim-compact-filter-popover">
            <div className="sim-filter-picker-head">
                <input ref={inputRef} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search uma, outfit, or style…" aria-label={`Search ${label.toLowerCase()} options`} />
                {values.length > 0 && <button type="button" onClick={() => onChange([])}>Clear</button>}
            </div>
            <div className="sim-filter-picker-list" role="listbox" aria-multiselectable="true">
                {visible.map(option => {
                    const selected = selectedKeys.has(option.key);
                    const color = colors[option.style] ?? '#718096';
                    return <button type="button" role="option" aria-selected={selected} className={selected ? 'is-selected' : ''} key={option.key} onClick={() => toggle(option)}>
                        <OptionPortrait option={option} color={color} />
                        <span className="sim-filter-picker-option-text"><strong>{option.name}</strong><small style={{ color }}>{option.detail}</small></span>
                        <span className="sim-filter-picker-check" aria-hidden="true">{selected ? '✓' : '+'}</span>
                    </button>;
                })}
                {!matches.length && <span className="sim-filter-picker-empty">No matching filter options</span>}
                {matches.length > visible.length && <span className="sim-filter-picker-limit">Keep typing to narrow {matches.length.toLocaleString('en-US')} options</span>}
            </div>
        </div>}
    </div>;
}

export default function PerformerFilters({ slots, cards, pairs, catalog, onNeedCatalog, onSlotsChange }: {
    slots: Requirement[];
    cards: Record<number, Card>;
    pairs: Pair[];
    catalog?: LobbyEditorCatalog;
    onNeedCatalog?: () => void;
    onSlotsChange: (slots: Requirement[]) => void;
}) {
    const [detailSlot, setDetailSlot] = useState<number | null>(null);
    const options = useMemo(() => buildPerformerFilterOptions(pairs), [pairs]);

    const included = slots.filter(slot => !slot.exclude).slice(0, 3);
    while (included.length < 3) included.push({});
    const allowed = included.map(slot => ({ values: matchersFromRequirement(slot), details: slot.details ?? [] }));
    const hidden = slots.filter(slot => slot.exclude).flatMap(matchersFromRequirement);
    const emit = (nextAllowed: { values: TeamMatcher[]; details: BuildDetailFilter[] }[], nextHidden: TeamMatcher[]) => onSlotsChange([
        ...nextAllowed.map(slot => requirementFromMatchers(slot.values, false, slot.details)),
        ...(nextHidden.length ? [requirementFromMatchers(nextHidden, true)] : []),
    ]);

    return <div className="sim-compact-filter-board">
        {allowed.map((slot, index) => <CompactFilterRow
            key={index}
            label="Allow"
            context={`Team slot ${index + 1}`}
            tone="allow"
            values={slot.values}
            details={slot.details}
            onEditDetails={() => { onNeedCatalog?.(); setDetailSlot(index); }}
            options={options}
            cards={cards}
            emptyText="Any member"
            onChange={next => emit(allowed.map((current, slotIndex) => slotIndex === index ? { ...current, values: next } : current), hidden)}
        />)}
        <CompactFilterRow
            label="Hide"
            context="Entire team"
            tone="hide"
            values={hidden}
            options={options}
            cards={cards}
            emptyText="Nothing hidden"
            onChange={next => emit(allowed, next)}
        />
        {detailSlot !== null && <PerformerFilterDetails key={detailSlot} show slot={detailSlot + 1} value={allowed[detailSlot].details} catalog={catalog} onClose={() => setDetailSlot(null)} onSave={details => emit(allowed.map((slot, index) => index === detailSlot ? { ...slot, details } : slot), hidden)} />}
    </div>;
}
