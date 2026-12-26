import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dropdown, Modal } from 'react-bootstrap';
import AssetLoader from '../../data/AssetLoader';
import { getSkillIconUrl } from '../../data/skillIcons';
import UMDatabaseWrapper from '../../data/UMDatabaseWrapper';
import { calculateRankScore } from '../../data/TrainedCharaData';
import { createLobbyUmaFile, lobbyUmaFilename } from './lobbyUmaFile';
import { STRATEGY_NAMES } from '../MultiRacePage/components/WinDistributionCharts/constants';
import { Portrait } from './components';
import {
    changeLobbyRunnerIdentity,
    isBaseUniqueSkillId,
    lobbySkillFamilyId,
    LOBBY_APTITUDES,
    LOBBY_DEFAULT_FAN_COUNT,
    LOBBY_MAX_EDITABLE_SKILLS,
    LOBBY_RUNNING_STYLES,
    LOBBY_STAT_MAX,
    LOBBY_STAT_MIN,
    replaceLobbySkillFamily,
    type LobbyEditorCatalog,
    type LobbyRunnerEdit,
} from './lobby';
import type { Card, Summary } from './types';

type Props = {
    data: Summary;
    initial: LobbyRunnerEdit;
    catalog: LobbyEditorCatalog;
    createMode?: boolean;
    onSave: (value: LobbyRunnerEdit) => void;
    onClose: () => void;
};

const stats = [
    ['speed', 'Speed'],
    ['stamina', 'Stamina'],
    ['power', 'Power'],
    ['guts', 'Guts'],
    ['wit', 'Wit'],
] as const;

const aptitudeFields = [
    ['Surface', 1],
    ['Distance', 0],
    ['Strategy', 2],
] as const;

function cardCharacterName(cardId: number, card?: Card): string {
    return card?.name ?? UMDatabaseWrapper.charas[Math.floor(cardId / 100)]?.name ?? `Uma ${Math.floor(cardId / 100)}`;
}

function cardLabel(cardId: number, card?: Card): string {
    const character = cardCharacterName(cardId, card);
    const outfit = card?.outfit || UMDatabaseWrapper.cards[cardId]?.name;
    return outfit ? `${character} - ${outfit}` : `${character} - ${cardId}`;
}

function skillName(skillId: number): string {
    return UMDatabaseWrapper.skillNameWithEnglishFallback(skillId);
}

const FAN_COUNT_SCALING_SKILL_IDS = new Set([210071, 210072]); // I Wanna Win with You, On the Way to Our Dream
const CAREER_WIN_SCALING_SKILL_IDS = new Set([210061, 210062]); // Radiant Star, Glittering Star
const RUNNING_STYLE_ICON_NAMES: Record<number, string> = { 1: 'front', 2: 'pace', 3: 'late', 4: 'end' };

function SkillIcon({ skillId }: { skillId: number }) {
    const url = getSkillIconUrl(skillId);
    return url ? <img src={url} alt="" loading="lazy" /> : <span className="sim-lobby-skill-placeholder" aria-hidden="true">◇</span>;
}

export default function LobbyRunnerEditor({ data, initial, catalog, createMode = false, onSave, onClose }: Props) {
    const initialEdit = () => ({ ...structuredClone(initial), fanCount: initial.fanCount ?? LOBBY_DEFAULT_FAN_COUNT });
    const [edit, setEdit] = useState<LobbyRunnerEdit>(initialEdit);
    const [umaOpen, setUmaOpen] = useState(false);
    const [umaSearch, setUmaSearch] = useState('');
    const [skillSearch, setSkillSearch] = useState('');
    const umaToggleRef = useRef<HTMLButtonElement>(null);
    const umaSearchRef = useRef<HTMLInputElement>(null);
    const umaMenuRef = useRef<HTMLDivElement>(null);
    const skillSearchRef = useRef<HTMLInputElement>(null);
    const skillResultsRef = useRef<HTMLDivElement>(null);
    const selectedIds = useMemo(() => new Set(edit.skills.map(([skillId]) => skillId)), [edit.skills]);
    const selectedFamilies = useMemo(() => new Set(edit.skills.map(([skillId]) => lobbySkillFamilyId(skillId))), [edit.skills]);
    const cards = useMemo(() => [...new Set([...catalog.cards, edit.cardId])]
        .filter(cardId => data.cards[cardId])
        .sort((a, b) => cardLabel(a, data.cards[a]).localeCompare(cardLabel(b, data.cards[b]))),
    [catalog.cards, data.cards, edit.cardId]);
    const filteredCards = useMemo(() => {
        const query = umaSearch.trim().toLocaleLowerCase();
        if (!query) return cards;
        return cards.filter(cardId => `${cardLabel(cardId, data.cards[cardId])} ${cardId}`.toLocaleLowerCase().includes(query));
    }, [cards, data.cards, umaSearch]);
    const availableSkills = useMemo(() => {
        const query = skillSearch.trim().toLocaleLowerCase();
        if (!query) return [];
        return catalog.skills.filter(skillId => !isBaseUniqueSkillId(skillId))
            .filter(skillId => !selectedIds.has(skillId))
            .filter(skillId => edit.skills.length < LOBBY_MAX_EDITABLE_SKILLS || selectedFamilies.has(lobbySkillFamilyId(skillId)))
            .map(skillId => ({ skillId, name: skillName(skillId) }))
            .filter(skill => skill.name.toLocaleLowerCase().includes(query) || String(skill.skillId).includes(query))
            .sort((a, b) => a.name.localeCompare(b.name) || a.skillId - b.skillId)
            .slice(0, 30);
    }, [catalog.skills, edit.skills.length, selectedFamilies, selectedIds, skillSearch]);
    const uniqueId = edit.uniqueSkillId;
    const selectedCard = data.cards[edit.cardId];
    const hasFanScalingSkill = edit.skills.some(([skillId]) => FAN_COUNT_SCALING_SKILL_IDS.has(skillId));
    const hasWinScalingSkill = edit.skills.some(([skillId]) => CAREER_WIN_SCALING_SKILL_IDS.has(skillId));
    const validStats = edit.stats.every(value => Number.isInteger(value) && value >= LOBBY_STAT_MIN && value <= LOBBY_STAT_MAX);
    const validFans = !hasFanScalingSkill || (Number.isInteger(edit.fanCount) && edit.fanCount! >= 0 && edit.fanCount! <= 2147483647);
    const validWins = !hasWinScalingSkill || (Number.isInteger(edit.singleModeWinCount) && edit.singleModeWinCount! >= 0 && edit.singleModeWinCount! <= 2147483647);
    const canSubmit = validStats && validFans && validWins;
    const [exportError, setExportError] = useState('');
    const exportUma = () => {
        try {
            const rankScore = calculateRankScore(edit.stats,
                [{ skillId: edit.uniqueSkillId, level: edit.uniqueSkillLevel }, ...edit.skills.map(([skillId, level]) => ({ skillId, level }))],
                Object.fromEntries([1, 2, 3, 4].map(id => [id, 8 - 'SABCDEFG'.indexOf(edit.aptitudes[0])])),
                Object.fromEntries([1, 2, 3, 4].map(id => [id, 8 - 'SABCDEFG'.indexOf(edit.aptitudes[2])])));
            const exported = createLobbyUmaFile(edit, data.meta, rankScore);
            const url = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2) + '\n'], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = lobbyUmaFilename(cardCharacterName(edit.cardId, selectedCard), edit);
            document.body.appendChild(link); link.click(); link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setExportError('');
        } catch (cause) { setExportError(cause instanceof Error ? cause.message : 'Could not export uma.'); }
    };

    const toggleUmaMenu = (show: boolean) => {
        setUmaOpen(show);
        if (show) requestAnimationFrame(() => umaSearchRef.current?.focus());
        else setUmaSearch('');
    };
    const handleUmaSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        event.stopPropagation();
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            umaMenuRef.current?.querySelector<HTMLButtonElement>('.dropdown-item')?.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            setUmaOpen(false);
            setUmaSearch('');
            requestAnimationFrame(() => umaToggleRef.current?.focus());
        }
    };

    const setStat = (index: number, value: string) => {
        const next = [...edit.stats] as LobbyRunnerEdit['stats'];
        next[index] = Number(value);
        setEdit(previous => ({ ...previous, stats: next }));
    };
    const setAptitude = (index: number, value: LobbyRunnerEdit['aptitudes'][number]) => {
        const next = [...edit.aptitudes] as LobbyRunnerEdit['aptitudes'];
        next[index] = value;
        setEdit(previous => ({ ...previous, aptitudes: next }));
    };
    const addSkill = (skillId: number) => {
        if (selectedIds.has(skillId)) return;
        setEdit(previous => {
            const skills = replaceLobbySkillFamily(previous.skills, skillId);
            if (skills.length > LOBBY_MAX_EDITABLE_SKILLS) return previous;
            return {
                ...previous,
                skills,
                ...(CAREER_WIN_SCALING_SKILL_IDS.has(skillId) && previous.singleModeWinCount === undefined ? { singleModeWinCount: 20 } : {}),
            };
        });
        setSkillSearch('');
        requestAnimationFrame(() => skillSearchRef.current?.focus());
    };
    const removeSkill = (skillId: number) => setEdit(previous => ({
        ...previous,
        skills: previous.skills.filter(([candidate]) => candidate !== skillId),
    }));
    const focusSkillResult = (index: number) => {
        const buttons = skillResultsRef.current?.querySelectorAll<HTMLButtonElement>('button');
        buttons?.[Math.max(0, Math.min(index, buttons.length - 1))]?.focus();
    };
    const handleSkillSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'ArrowDown' || availableSkills.length === 0) return;
        event.preventDefault();
        focusSkillResult(0);
    };
    const handleSkillResultKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusSkillResult(index + 1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (index === 0) skillSearchRef.current?.focus();
            else focusSkillResult(index - 1);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            skillSearchRef.current?.focus();
        }
    };

    return <Modal show onHide={onClose} size="xl" centered scrollable className="sim-runner-editor" aria-labelledby="sim-runner-editor-title">
        <Modal.Header closeButton closeVariant="white">
            <div className="sim-runner-editor-heading">
                <Portrait card={edit.cardId} name={selectedCard?.name ?? 'Selected uma'} />
                <Modal.Title id="sim-runner-editor-title">{createMode ? 'Add custom uma' : 'Edit race build'}</Modal.Title>
            </div>
        </Modal.Header>
        <Modal.Body>
            <div className="sim-runner-editor-layout">
                <section className="sim-runner-editor-section">
                    <label className="sim-runner-editor-field">Uma
                        <Dropdown className="sim-lobby-uma-select" show={umaOpen} onToggle={toggleUmaMenu}>
                            <Dropdown.Toggle ref={umaToggleRef} id="sim-lobby-uma-select" title={cardLabel(edit.cardId, selectedCard)}>
                                <Portrait card={edit.cardId} name="" />
                                <span>{cardCharacterName(edit.cardId, selectedCard)}</span>
                            </Dropdown.Toggle>
                            <Dropdown.Menu ref={umaMenuRef} aria-label="Uma">
                                <div className="sim-lobby-uma-search">
                                    <input
                                        ref={umaSearchRef}
                                        type="search"
                                        value={umaSearch}
                                        aria-label="Search umas"
                                        placeholder="Search uma"
                                        onChange={event => setUmaSearch(event.target.value)}
                                        onKeyDown={handleUmaSearchKeyDown}
                                    />
                                </div>
                                {filteredCards.map(cardId => {
                                    const card = data.cards[cardId];
                                    const label = cardLabel(cardId, card);
                                    return <Dropdown.Item
                                        key={cardId}
                                        active={cardId === edit.cardId}
                                        aria-label={label}
                                        title={label}
                                        onClick={() => setEdit(previous => changeLobbyRunnerIdentity(previous, cardId))}
                                    >
                                        <Portrait card={cardId} name="" />
                                        <span>{cardCharacterName(cardId, card)}</span>
                                    </Dropdown.Item>;
                                })}
                                {filteredCards.length === 0 && <span className="sim-lobby-uma-empty" role="status">No matching uma.</span>}
                            </Dropdown.Menu>
                        </Dropdown>
                    </label>
                    <div className="sim-lobby-unique-skill" title={`Unique skill ID: ${uniqueId}`}>
                        <SkillIcon skillId={uniqueId} />
                        <div><span>Unique skill</span><strong>{skillName(uniqueId)}</strong></div>
                        <label>Level<select value={edit.uniqueSkillLevel} onChange={event => setEdit(previous => ({ ...previous, uniqueSkillLevel: Number(event.target.value) }))}>
                            {Array.from({ length: 6 }, (_, index) => index + 1).map(level => <option key={level} value={level}>Lv. {level}</option>)}
                        </select></label>
                    </div>
                    {hasFanScalingSkill && <>
                        <label className="sim-runner-editor-field sim-lobby-fan-count">Fan count
                            <input type="number" min={0} max={2147483647} step={1}
                                value={Number.isNaN(edit.fanCount) ? '' : (edit.fanCount ?? '')}
                                onChange={event => setEdit(previous => ({ ...previous, fanCount: event.target.value === '' ? NaN : Number(event.target.value) }))} />
                        </label>
                        {!validFans && <p className="sim-query-error" role="alert">Fan count must be a whole number from 0 to 2,147,483,647.</p>}
                    </>}
                    {hasWinScalingSkill && <>
                        <label className="sim-runner-editor-field sim-lobby-fan-count">Career wins
                            <input type="number" min={0} max={2147483647} step={1}
                                value={edit.singleModeWinCount === undefined || Number.isNaN(edit.singleModeWinCount) ? '' : edit.singleModeWinCount}
                                onChange={event => setEdit(previous => ({ ...previous, singleModeWinCount: event.target.value === '' ? NaN : Number(event.target.value) }))} />
                        </label>
                        {!validWins && <p className="sim-query-error" role="alert">Career wins must be a whole number from 0 to 2,147,483,647.</p>}
                    </>}
                </section>

                <section className="sim-runner-editor-section">
                    <div className="sim-lobby-stat-editor">{stats.map(([icon, label], index) => <label key={icon}>
                        <span><img src={AssetLoader.getStatIcon(icon)} alt="" />{label}</span>
                        <input type="number" min={LOBBY_STAT_MIN} max={LOBBY_STAT_MAX} step={1} value={Number.isNaN(edit.stats[index]) ? '' : edit.stats[index]} onChange={event => setStat(index, event.target.value)} />
                    </label>)}</div>
                    {!validStats && <p className="sim-query-error" role="alert">Every stat must be a whole number from {LOBBY_STAT_MIN} to {LOBBY_STAT_MAX}.</p>}
                    <div className="sim-lobby-race-settings">
                        <div className="sim-lobby-aptitude-editor">{aptitudeFields.map(([label, aptitudeIndex]) => {
                            const currentRank = edit.aptitudes[aptitudeIndex];
                            return <div key={label} className="sim-lobby-aptitude-field">
                                <span>{label}</span>
                                <Dropdown className="sim-lobby-aptitude-select">
                                    <Dropdown.Toggle id={`sim-lobby-aptitude-${label.toLowerCase()}`} aria-label={`${label} aptitude: ${currentRank}`}>
                                        <img src={AssetLoader.getGradeIcon(currentRank)!} alt="" />
                                    </Dropdown.Toggle>
                                    <Dropdown.Menu aria-label={`${label} aptitude`}>
                                        {LOBBY_APTITUDES.map(rank => <Dropdown.Item
                                            key={rank}
                                            active={rank === currentRank}
                                            aria-label={`${label} aptitude ${rank}`}
                                            onClick={() => setAptitude(aptitudeIndex, rank)}
                                        >
                                            <img src={AssetLoader.getGradeIcon(rank)!} alt="" />
                                        </Dropdown.Item>)}
                                    </Dropdown.Menu>
                                </Dropdown>
                            </div>;
                        })}</div>
                        <div className="sim-lobby-running-style">
                            <span>Running style</span>
                            <div className="sim-lobby-style-picker" role="radiogroup" aria-label="Running style">
                                {LOBBY_RUNNING_STYLES.map(style => {
                                    const active = edit.runningStyle === style;
                                    const icon = AssetLoader.getStatIcon(RUNNING_STYLE_ICON_NAMES[style] ?? 'front');
                                    return <button
                                        key={style}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        aria-label={STRATEGY_NAMES[style]}
                                        title={STRATEGY_NAMES[style]}
                                        className={`sim-lobby-style-btn${active ? ' is-active' : ''}`}
                                        onClick={() => setEdit(previous => ({ ...previous, runningStyle: style }))}
                                    >
                                        {icon ? <img src={icon} alt="" /> : <span>{STRATEGY_NAMES[style]}</span>}
                                    </button>;
                                })}
                            </div>
                        </div>
                    </div>
                </section>

                <section className="sim-runner-editor-section sim-runner-editor-skills">
                    <header><h3>Learned skills - {edit.skills.length}/{LOBBY_MAX_EDITABLE_SKILLS}</h3></header>
                    <div className="sim-lobby-skill-search">
                        <input ref={skillSearchRef} id="sim-lobby-skill-search" type="search" aria-label="Add a skill" value={skillSearch} onChange={event => setSkillSearch(event.target.value)} onKeyDown={handleSkillSearchKeyDown} aria-controls="sim-lobby-skill-results" aria-expanded={Boolean(skillSearch.trim())} placeholder="Add a skill by name or ID..." />
                        {skillSearch.trim() && <div ref={skillResultsRef} id="sim-lobby-skill-results" className="sim-lobby-skill-results">{availableSkills.length ? availableSkills.map((skill, index) => <button key={skill.skillId} type="button" onKeyDown={event => handleSkillResultKeyDown(event, index)} onClick={() => addSkill(skill.skillId)}>
                            <SkillIcon skillId={skill.skillId} /><span><strong>{skill.name}</strong><small>{skill.skillId}</small></span><b aria-hidden="true">+</b>
                        </button>) : <span>No matching skills found.</span>}</div>}
                    </div>
                    <div className="sim-lobby-selected-skills">{edit.skills.map(([skillId]) => <div key={skillId} title={`${skillName(skillId)} (ID ${skillId})`}>
                        <SkillIcon skillId={skillId} /><span><strong>{skillName(skillId)}</strong></span>
                        <button type="button" className="sim-lobby-skill-remove" onClick={() => removeSkill(skillId)} aria-label={`Remove ${skillName(skillId)}`} title="Remove skill">×</button>
                    </div>)}</div>
                </section>
            </div>
        </Modal.Body>
        <Modal.Footer>
            {exportError && <p className="sim-query-error" role="alert">{exportError}</p>}
            <button type="button" className="sim-link" onClick={() => setEdit(initialEdit())}>Reset changes</button>
            <div><button type="button" className="sim-button sim-button-secondary" disabled={!canSubmit} onClick={exportUma}>Export uma</button><button type="button" className="sim-button sim-button-secondary" onClick={onClose}>Cancel</button><button type="button" className="sim-button" disabled={!canSubmit} onClick={() => onSave(edit)}>{createMode ? 'Add uma' : 'Save changes'}</button></div>
        </Modal.Footer>
    </Modal>;
}
