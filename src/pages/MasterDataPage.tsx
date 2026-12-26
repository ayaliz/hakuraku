import React, { useState, useEffect, useRef } from 'react';
import './MasterDataPage.css';
import { Alert, Button, ButtonGroup, Col, Container, Dropdown, Row, Spinner, Tab, Tabs } from 'react-bootstrap';
import pako from 'pako';
import initSqlJs, { Database, QueryExecResult } from 'sql.js';
import { useLocation, useNavigate } from 'react-router-dom';
import CodeMirror from '@uiw/react-codemirror';
import { sql as sqlLang, SQLite } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';

let cachedDb: Database | null = null;

const isDateColumn = (col: string) => col.endsWith('_date');
const formatUnixTimestamp = (ts: number) =>
    new Date(ts * 1000).toLocaleString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

interface VersionEntry {
    hash: string;
    short_hash: string;
    date: string;
    previous_hash: string | null;
    summary: DiffSummary | null;
}

interface DiffSummary {
    tables_changed: number;
    added: number;
    removed: number;
    modified: number;
}

interface TableDiff {
    columns: string[];
    added: any[][];
    removed: any[][];
    modified: Array<{ key: any; before: any[]; after: any[] }>;
}

interface DiffData {
    from_hash: string;
    to_hash: string;
    date: string;
    summary: DiffSummary;
    tables: Record<string, TableDiff>;
}

function DiffChevron({ open }: { open: boolean }) {
    return (
        <svg
            className={`mdb-diff-chevron${open ? ' mdb-diff-chevron--open' : ''}`}
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
        >
            <path d="M4 2.5L7.5 6L4 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function SqlBrowserTab({ active }: { active: boolean }) {
    const location = useLocation();
    const params = new URLSearchParams(location.search);
    const queryParam = params.get('q') ?? '';
    const filterParam = params.get('filter') ?? '';

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tableList, setTableList] = useState<string[]>([]);
    const [sqlSchema, setSqlSchema] = useState<Record<string, string[]>>({});
    const [sql, setSql] = useState(queryParam);
    const [results, setResults] = useState<QueryExecResult[] | null>(null);
    const [queryError, setQueryError] = useState<string | null>(null);
    const [dbLoaded, setDbLoaded] = useState(!!cachedDb);
    const [copied, setCopied] = useState(false);
    const [crossRef, setCrossRef] = useState<{ column: string; tables: string[] } | null>(null);
    const [filterText, setFilterText] = useState(filterParam);
    const [tableSearch, setTableSearch] = useState('');

    const executeQuery = (db: Database, sqlStr: string) => {
        setCrossRef(null);
        setQueryError(null);
        try {
            const stmt = db.prepare(sqlStr);
            try {
                const columns = stmt.getColumnNames();
                const values: QueryExecResult['values'] = [];
                while (stmt.step()) {
                    values.push(stmt.get());
                }
                setResults(columns.length > 0 || values.length > 0 ? [{ columns, values }] : []);
            } finally {
                stmt.free();
            }
        } catch (e: any) {
            setQueryError(String(e));
            setResults(null);
        }
    };

    const loadDatabase = async (autoRunQuery?: string) => {
        if (cachedDb) {
            populateTables(cachedDb);
            setDbLoaded(true);
            if (autoRunQuery) executeQuery(cachedDb, autoRunQuery);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const SQL = await initSqlJs({
                locateFile: () => import.meta.env.BASE_URL + 'sql-wasm.wasm',
            });
            const resp = await fetch(import.meta.env.BASE_URL + 'data/masterdata/master.mdb.gz');
            if (!resp.ok) throw new Error(`Failed to fetch master.mdb.gz: ${resp.status}`);
            const compressed = new Uint8Array(await resp.arrayBuffer());
            const decompressed = pako.inflate(compressed);
            cachedDb = new SQL.Database(decompressed);
            populateTables(cachedDb);
            setDbLoaded(true);
            if (autoRunQuery) executeQuery(cachedDb, autoRunQuery);
        } catch (e: any) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    };

    const loadStartedRef = useRef(false);

    useEffect(() => {
        if (!active && !queryParam) return;
        if (cachedDb) {
            populateTables(cachedDb);
            setDbLoaded(true);
            if (queryParam && !loadStartedRef.current) {
                loadStartedRef.current = true;
                executeQuery(cachedDb, queryParam);
            }
            return;
        }
        if (loadStartedRef.current) return;
        loadStartedRef.current = true;
        void loadDatabase(queryParam || undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active]);

    const populateTables = (db: Database) => {
        const res = db.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;");
        if (res.length === 0) return;
        const tables = res[0].values.map((r) => String(r[0]));
        const schema: Record<string, string[]> = {};
        const nonEmpty: string[] = [];
        for (const t of tables) {
            if (db.exec(`SELECT 1 FROM "${t}" LIMIT 1`).length === 0) continue;
            nonEmpty.push(t);
            const info = db.exec(`PRAGMA table_info("${t}")`);
            schema[t] = info.length > 0 ? info[0].values.map(row => String(row[1])) : [];
        }
        setTableList(nonEmpty);
        setSqlSchema(schema);
    };

    const handleTableClick = (table: string) => {
        const q = `SELECT * FROM "${table}" LIMIT 100`;
        setSql(q);
        setFilterText('');
        setQueryError(null);
        if (cachedDb) executeQuery(cachedDb, q);
    };

    const runQuery = () => {
        if (!cachedDb) return;
        executeQuery(cachedDb, sql);
    };

    const handleColumnClick = (columnName: string) => {
        if (!cachedDb) return;
        const tablesRes = cachedDb.exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;");
        if (tablesRes.length === 0) { setCrossRef({ column: columnName, tables: [] }); return; }
        const allTables = tablesRes[0].values.map(r => String(r[0]));
        const matching = allTables.filter(t => {
            const info = cachedDb!.exec(`PRAGMA table_info("${t}")`);
            return info.length > 0 && info[0].values.some(row => String(row[1]) === columnName);
        });
        setCrossRef({ column: columnName, tables: matching });
    };

    const exportData = (format: 'csv' | 'json') => {
        if (!results || results.length === 0) return;
        const res = results[0];
        const filteredRows = res.values.filter(row =>
            !filterText || row.some(cell => cell !== null && String(cell).toLowerCase().includes(filterText.toLowerCase()))
        );
        let content: string;
        let mime: string;
        let ext: string;
        if (format === 'csv') {
            const escape = (v: any) => {
                const s = v === null ? '' : String(v);
                return /[,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            };
            const lines = [res.columns.map(escape).join(','), ...filteredRows.map(row => row.map(escape).join(','))];
            content = lines.join('\r\n');
            mime = 'text/csv';
            ext = 'csv';
        } else {
            const objects = filteredRows.map(row =>
                Object.fromEntries(res.columns.map((col, i) => [col, row[i]]))
            );
            content = JSON.stringify(objects, null, 2);
            mime = 'application/json';
            ext = 'json';
        }
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `export.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const copyShareLink = () => {
        const base = `${window.location.origin}/masterdata`;
        const qs = new URLSearchParams({ q: sql, ...(filterText ? { filter: filterText } : {}) });
        const url = `${base}?${qs.toString()}`;
        navigator.clipboard.writeText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    };

    return (
        <div className="mt-3">
            {!dbLoaded && loading && (
                <div className="mdb-loading-state">
                    <Spinner animation="border" size="sm" />
                    <span>Loading master database...</span>
                </div>
            )}
            {error && (
                <Alert variant="danger" className="d-flex align-items-center justify-content-between gap-3 flex-wrap">
                    <span>{error}</span>
                    <Button size="sm" className="mdb-btn-secondary" onClick={() => { loadStartedRef.current = true; void loadDatabase(queryParam || undefined); }}>
                        Retry
                    </Button>
                </Alert>
            )}

            {dbLoaded && (
                <Row>
                    <Col md={3} className="mdb-tables-col">
                        <div className="mb-2 d-flex align-items-center mdb-tables-header">
                            <strong>Tables</strong>
                            <input
                                type="text"
                                className="form-control form-control-sm mdb-table-search"
                                placeholder="Search..."
                                value={tableSearch}
                                onChange={(e) => setTableSearch(e.target.value)}
                            />
                        </div>
                        {tableList
                            .filter(t => !tableSearch || t.toLowerCase().includes(tableSearch.toLowerCase()))
                            .map((t) => (
                                <div
                                    key={t}
                                    onClick={() => handleTableClick(t)}
                                    className="table-row-hover mdb-table-item"
                                >
                                    {t}
                                </div>
                            ))
                        }
                    </Col>
                    <Col md={9}>
                        <div onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && sql.trim()) { e.preventDefault(); runQuery(); } }}>
                            <CodeMirror
                                value={sql}
                                onChange={(value) => setSql(value)}
                                extensions={[sqlLang({ dialect: SQLite, schema: sqlSchema })]}
                                theme={oneDark}
                                basicSetup={{ lineNumbers: false, foldGutter: false }}
                                className="mdb-editor"
                            />
                        </div>
                        <div className="mdb-query-toolbar">
                            <Button className="mdb-btn-primary" onClick={runQuery} disabled={!sql.trim()} title="Ctrl+Enter / Cmd+Enter">
                                Run Query
                            </Button>
                            <Button className="mdb-btn-secondary" onClick={copyShareLink} disabled={!sql.trim()}>
                                {copied ? 'Copied!' : 'Share'}
                            </Button>
                            <Dropdown as={ButtonGroup}>
                                <Dropdown.Toggle className="mdb-btn-secondary" disabled={!results || results.length === 0}>
                                    Export
                                </Dropdown.Toggle>
                                <Dropdown.Menu>
                                    <Dropdown.Item onClick={() => exportData('csv')}>CSV</Dropdown.Item>
                                    <Dropdown.Item onClick={() => exportData('json')}>JSON</Dropdown.Item>
                                </Dropdown.Menu>
                            </Dropdown>
                            <input
                                type="text"
                                className="form-control mdb-filter-input"
                                placeholder="Filter rows..."
                                value={filterText}
                                onChange={(e) => setFilterText(e.target.value)}
                            />
                        </div>
                        {queryError && <Alert variant="danger" className="mt-2">{queryError}</Alert>}
                        {results !== null && results.length === 0 && (
                            <Alert variant="info" className="mt-2">Query returned no results.</Alert>
                        )}
                        {results && results.length > 0 && (
                            <div className="mdb-results-scroll">
                                {results.map((res, i) => (
                                    <table key={i} className="table table-sm table-bordered haku-table mdb-results-table">
                                        <thead>
                                            <tr>
                                                {res.columns.map((c) => (
                                                    <th key={c} onClick={() => handleColumnClick(c)} className="mdb-col-header" title="Find tables with this column">
                                                        {c}
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {res.values
                                                .filter(row => !filterText || row.some(cell => cell !== null && String(cell).toLowerCase().includes(filterText.toLowerCase())))
                                                .map((row, ri) => (
                                                    <tr key={ri}>
                                                        {row.map((cell, ci) => (
                                                            <td key={ci}>
                                                                {cell === null
                                                                    ? <em>NULL</em>
                                                                    : isDateColumn(res.columns[ci]) && typeof cell === 'number' && cell > 0
                                                                        ? <>{cell}<br /><small className="text-muted">{formatUnixTimestamp(cell)}</small></>
                                                                        : String(cell)
                                                                }
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))
                                            }
                                        </tbody>
                                    </table>
                                ))}
                            </div>
                        )}
                        {crossRef && (
                            <div className="mt-3 p-2 mdb-crossref-box">
                                <div className="d-flex justify-content-between align-items-center mb-2">
                                    <span>
                                        <strong><code>{crossRef.column}</code></strong>
                                        {' '}found in {crossRef.tables.length} table(s)
                                    </span>
                                    <Button variant="outline-secondary" size="sm" onClick={() => setCrossRef(null)}>✕</Button>
                                </div>
                                {crossRef.tables.length === 0
                                    ? <span className="text-muted">Not found in any table.</span>
                                    : crossRef.tables.map(t => (
                                        <span
                                            key={t}
                                            onClick={() => handleTableClick(t)}
                                            className="badge text-bg-secondary me-1 mdb-crossref-badge"
                                        >
                                            {t}
                                        </span>
                                    ))
                                }
                            </div>
                        )}
                    </Col>
                </Row>
            )}
        </div>
    );
}

function VersionHistoryTab() {
    const location = useLocation();
    const navigate = useNavigate();
    const urlParams = new URLSearchParams(location.search);
    const diffParam = urlParams.get('diff');
    const tableParam = urlParams.get('table');

    const [versions, setVersions] = useState<VersionEntry[] | null>(null);
    const [versionsError, setVersionsError] = useState<string | null>(null);
    const [selectedDiff, setSelectedDiff] = useState<string | null>(null);
    const [diffData, setDiffData] = useState<DiffData | null>(null);
    const [diffLoading, setDiffLoading] = useState(false);
    const [diffError, setDiffError] = useState<string | null>(null);
    const [collapsedTables, setCollapsedTables] = useState<Set<string>>(new Set());
    const [scrollToTable] = useState<string | null>(tableParam);

    useEffect(() => {
        fetch(import.meta.env.BASE_URL + 'data/masterdata/versions.json', { cache: 'no-cache' })
            .then((r) => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
            })
            .then((data: VersionEntry[]) => setVersions([...data].reverse()))
            .catch((e) => setVersionsError(String(e)));
    }, []);

    const fetchDiff = async (short_hash: string) => {
        setSelectedDiff(short_hash);
        setDiffData(null);
        setDiffError(null);
        setDiffLoading(true);
        try {
            const resp = await fetch(import.meta.env.BASE_URL + `data/masterdata/diffs/${short_hash}.json.gz`);
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const compressed = new Uint8Array(await resp.arrayBuffer());
            const text = pako.inflate(compressed, { to: 'string' });
            const parsed = JSON.parse(text) as DiffData;
            setDiffData(parsed);
            setCollapsedTables(new Set(Object.keys(parsed.tables)));
        } catch (e: any) {
            setDiffError(String(e));
            setCollapsedTables(new Set());
        } finally {
            setDiffLoading(false);
        }
    };

    // Auto-load diff specified in URL on initial mount
    const autoLoaded = useRef(false);
    useEffect(() => {
        if (!versions || !diffParam || autoLoaded.current) return;
        autoLoaded.current = true;
        const version = versions.find(v => v.short_hash === diffParam && v.summary);
        if (version) fetchDiff(diffParam);
    }, [versions]);

    const loadDiff = async (short_hash: string) => {
        if (selectedDiff === short_hash) {
            setSelectedDiff(null);
            setDiffData(null);
            navigate({ search: '' }, { replace: true });
            return;
        }
        navigate({ search: '?' + new URLSearchParams({ diff: short_hash }).toString() }, { replace: true });
        await fetchDiff(short_hash);
    };

    const toggleTable = (name: string) => {
        setCollapsedTables((prev) => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        });
    };

    const linkTable = (tableName: string) => {
        if (!selectedDiff) return;
        const search = '?' + new URLSearchParams({ diff: selectedDiff, table: tableName }).toString();
        navigate({ search }, { replace: true });
        const fullUrl = `${window.location.origin}/masterdata${search}`;
        navigator.clipboard.writeText(fullUrl);
    };

    if (versionsError) return <Alert variant="danger" className="mt-3">{versionsError}</Alert>;
    if (!versions) return <div className="mt-3"><Spinner animation="border" size="sm" /> Loading versions...</div>;
    if (versions.length === 0) return <Alert variant="info" className="mt-3">No version history yet.</Alert>;

    return (
        <div className="mt-3">
            {versions.map((v) => (
                <div key={v.hash} className="mb-2 p-2 mdb-version-entry">
                    <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap">
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            <code className="mdb-version-hash">{v.short_hash}</code>
                            <span className="mdb-version-date">{v.date}</span>
                            {v.summary && (
                                <span className="mdb-badge-group">
                                    <span className="mdb-badge mdb-badge--added">+{v.summary.added.toLocaleString('en-US')}</span>
                                    <span className="mdb-badge mdb-badge--removed">-{v.summary.removed.toLocaleString('en-US')}</span>
                                    <span className="mdb-badge mdb-badge--modified">~{v.summary.modified.toLocaleString('en-US')}</span>
                                    <span className="mdb-badge mdb-badge--neutral">{v.summary.tables_changed.toLocaleString('en-US')} tables</span>
                                </span>
                            )}
                            {!v.previous_hash && (
                                <span className="mdb-badge mdb-badge--info">Initial version</span>
                            )}
                        </div>
                        {v.summary && (
                            <Button
                                size="sm"
                                className="mdb-btn-secondary"
                                onClick={() => loadDiff(v.short_hash)}
                            >
                                {selectedDiff === v.short_hash ? 'Hide diff' : 'View diff'}
                            </Button>
                        )}
                    </div>

                    {selectedDiff === v.short_hash && (
                        <div className="mt-2">
                            {diffLoading && <><Spinner animation="border" size="sm" /> Loading diff...</>}
                            {diffError && <Alert variant="danger">{diffError}</Alert>}
                            {diffData && (
                                <DiffViewer
                                    diff={diffData}
                                    collapsedTables={collapsedTables}
                                    onToggleTable={toggleTable}
                                    onSetCollapsedTables={setCollapsedTables}
                                    scrollToTable={scrollToTable}
                                    onLinkTable={linkTable}
                                />
                            )}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
}

interface DiffViewerProps {
    diff: DiffData;
    collapsedTables: Set<string>;
    onToggleTable: (name: string) => void;
    onSetCollapsedTables: (tables: Set<string>) => void;
    scrollToTable?: string | null;
    onLinkTable: (tableName: string) => void;
}

function DiffViewer({ diff, collapsedTables, onToggleTable, onSetCollapsedTables, scrollToTable, onLinkTable }: DiffViewerProps) {
    const tableNames = Object.keys(diff.tables).sort();
    const tableRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const [copiedTable, setCopiedTable] = useState<string | null>(null);
    const allCollapsed = tableNames.length > 0 && collapsedTables.size >= tableNames.length;

    useEffect(() => {
        if (!scrollToTable) return;
        const el = tableRefs.current.get(scrollToTable);
        if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }, [scrollToTable]);

    const handleLinkTable = (e: React.MouseEvent, tableName: string) => {
        e.stopPropagation();
        onLinkTable(tableName);
        setCopiedTable(tableName);
        setTimeout(() => setCopiedTable(null), 2000);
    };

    return (
        <div>
            <div className="mdb-diff-toolbar">
                <Button
                    size="sm"
                    className="mdb-btn-secondary"
                    onClick={() => onSetCollapsedTables(allCollapsed ? new Set() : new Set(tableNames))}
                >
                    {allCollapsed ? 'Expand all' : 'Collapse all'}
                </Button>
            </div>
            {tableNames.map((tableName) => {
                const td = diff.tables[tableName];
                const collapsed = collapsedTables.has(tableName);
                const addedCount = td.added.length;
                const removedCount = td.removed.length;
                const modifiedCount = td.modified.length;
                return (
                    <div
                        key={tableName}
                        className={`mb-2 mdb-diff-card${scrollToTable === tableName ? ' mdb-diff-card--highlight' : ''}`}
                        ref={el => { if (el) tableRefs.current.set(tableName, el); else tableRefs.current.delete(tableName); }}
                    >
                        <div
                            className="p-2 d-flex align-items-center justify-content-between gap-2 mdb-diff-header"
                            onClick={() => onToggleTable(tableName)}
                        >
                            <span className="d-flex align-items-center gap-2 mdb-diff-title">
                                <strong>{tableName}</strong>
                                <span
                                    role="button"
                                    onClick={(e) => handleLinkTable(e, tableName)}
                                    title="Copy link to this table"
                                    className={`mdb-diff-anchor${copiedTable === tableName ? ' is-copied' : ''}`}
                                >
                                    {copiedTable === tableName ? '✓' : '#'}
                                </span>
                            </span>
                            <span className="d-inline-flex align-items-center gap-2 flex-shrink-0">
                                <span className="mdb-badge-group">
                                    {addedCount > 0 && <span className="mdb-badge mdb-badge--added">+{addedCount.toLocaleString('en-US')}</span>}
                                    {removedCount > 0 && <span className="mdb-badge mdb-badge--removed">-{removedCount.toLocaleString('en-US')}</span>}
                                    {modifiedCount > 0 && <span className="mdb-badge mdb-badge--modified">~{modifiedCount.toLocaleString('en-US')}</span>}
                                </span>
                                <DiffChevron open={!collapsed} />
                            </span>
                        </div>
                        {!collapsed && (
                            <div className="mdb-diff-table-wrap">
                                <table className="table table-sm table-bordered haku-table mb-0 mdb-diff-table">
                                    <thead>
                                        <tr>
                                            <th className="mdb-diff-change-col">Change</th>
                                            {td.columns.map((c) => <th key={c}>{c}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {td.added.map((row, i) => (
                                            <tr key={`add-${i}`} className="mdb-diff-row--added">
                                                <td><span className="mdb-badge mdb-badge--added">added</span></td>
                                                {row.map((cell, ci) => <td key={ci}>{cell === null ? <em>NULL</em> : String(cell)}</td>)}
                                            </tr>
                                        ))}
                                        {td.removed.map((row, i) => (
                                            <tr key={`rem-${i}`} className="mdb-diff-row--removed">
                                                <td><span className="mdb-badge mdb-badge--removed">removed</span></td>
                                                {row.map((cell, ci) => <td key={ci}>{cell === null ? <em>NULL</em> : String(cell)}</td>)}
                                            </tr>
                                        ))}
                                        {td.modified.map((mod, i) => (
                                            <tr key={`mod-${i}`} className="mdb-diff-row--modified">
                                                <td><span className="mdb-badge mdb-badge--modified">~</span></td>
                                                {mod.before.map((beforeCell, ci) => {
                                                    const afterCell = mod.after[ci];
                                                    const changed = beforeCell !== afterCell;
                                                    const val = (v: any) => v === null ? <em>NULL</em> : String(v);
                                                    if (!changed) return <td key={ci} className="mdb-diff-cell--unchanged">{val(beforeCell)}</td>;
                                                    return (
                                                        <td key={ci}>
                                                            <span className="mdb-diff-val--before">{val(beforeCell)}</span>
                                                            {' → '}
                                                            <span className="mdb-diff-val--after">{val(afterCell)}</span>
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

export default function MasterDataPage() {
    const location = useLocation();
    const defaultTab = new URLSearchParams(location.search).has('diff') ? 'history' : 'browser';
    const [activeTab, setActiveTab] = useState<string>(defaultTab);
    return (
        <Container className="mt-4">
            <Tabs
                activeKey={activeTab}
                onSelect={(k) => { if (k) setActiveTab(k); }}
                id="masterdata-tabs"
                className="masterdata-tabs"
                transition={false}
            >
                <Tab eventKey="browser" title="Table Browser">
                    <SqlBrowserTab active={activeTab === 'browser'} />
                </Tab>
                <Tab eventKey="history" title="Version History">
                    <VersionHistoryTab />
                </Tab>
            </Tabs>
        </Container>
    );
}
