import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Form, Spinner } from "react-bootstrap";
import type { AccountCapturedTeamMember, AccountCapturedTeamsResponse } from "../auth/authShared";
import { fetchAccountJson } from "../auth/accountRequest";
import PaginationControls from "../components/PaginationControls";
import UMDatabaseWrapper from "../data/UMDatabaseWrapper";
import RunnerCardContent from "./SimDataPage/RunnerCardContent";
import type { Runner, Style } from "./SimDataPage/types";
import "./SimDataPage/SimDataPage.css";
import "./AccountTeams.css";

function TeamMember({ member }: { member: AccountCapturedTeamMember }) {
    const name = UMDatabaseWrapper.charas[member.charaId]?.name ?? `Uma ${member.cardId}`;
    const runner: Runner = {
        id: String(member.cardId), card: member.cardId, chara: member.charaId,
        style: (member.displayStyle ?? member.runningStyle) as Style, racingStyle: member.runningStyle, score: member.rankScore,
        stats: [member.stats.speed, member.stats.stamina, member.stats.power, member.stats.guts, member.stats.wit],
        skills: member.skills.map(skill => [skill.id, skill.level]),
    };
    return <div className="sim-performer-member">
        <div className="account-captured-member-content">
            <RunnerCardContent runner={runner} card={{ chara: member.charaId, name, outfit: UMDatabaseWrapper.cards[member.cardId]?.name ?? "" }} />
        </div>
    </div>;
}

export default function AccountTeams({ linked }: { linked: boolean }) {
    const [page, setPage] = useState(1);
    const [cm, setCm] = useState<string | null>(null);
    const [campaigns, setCampaigns] = useState<string[]>([]);
    const [revision, setRevision] = useState(0);
    const [result, setResult] = useState<AccountCapturedTeamsResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!linked) {
            setResult(null); setCampaigns([]); setError(null);
            return;
        }
        const controller = new AbortController();
        setLoading(true); setError(null); setResult(null);
        void (async () => {
            try {
                const query = new URLSearchParams({ page: String(page), ...(cm ? { cm } : {}) });
                const body = await fetchAccountJson<AccountCapturedTeamsResponse>(`/api/account/teams?${query}`, controller.signal);
                if (!controller.signal.aborted) {
                    setResult(body);
                    setCampaigns(body.campaigns ?? []);
                }
            } catch (cause) {
                if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load your teams.");
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        })();
        return () => controller.abort();
    }, [linked, cm, page, revision]);
    return <Card className="auth-panel mt-4"><Card.Body>
        <div className="account-section-header">
            <h2 className="mb-1">Your teams</h2>
            {linked && <div className="d-flex align-items-center gap-2">
                {campaigns.length > 1 && <Form.Select size="sm" aria-label="Champions Meeting" value={cm ?? result?.cmId ?? campaigns[0]}
                    onChange={event => { setCm(event.target.value); setPage(1); }}>
                    {campaigns.map(id => <option key={id} value={id}>{id.replace(/-post$/, "").toUpperCase()}</option>)}
                </Form.Select>}
                <Button variant="outline-secondary" size="sm" disabled={loading} onClick={() => setRevision(v => v + 1)}>Refresh</Button>
            </div>}
        </div>
        {linked && result?.snapshotId && <p className="small text-secondary mt-2 mb-0">Published results and teams awaiting evaluation. Pending teams will be evaluated the next day.</p>}
        {!linked ? <p className="text-secondary mt-3 mb-0">Link your game account to view your captured teams.</p>
            : error ? <Alert variant="danger" className="mt-3 mb-0">{error}</Alert>
                : loading ? <div role="status" className="d-flex align-items-center gap-2 text-secondary mt-3"><Spinner animation="border" size="sm" />Loading your teams...</div>
                    : result && result.total === 0 ? <p className="text-secondary mt-3 mb-0">No captured teams found for this CM.</p>
                        : <div className="account-captured-teams">{result?.teams.map(team => <section key={`${team.cmId}:${team.id}`} className="account-captured-team">
                            <div className="account-captured-team-heading">
                                <strong>{team.cmId.toUpperCase()}</strong>
                                <Badge bg={team.status === "published" ? "success" : team.status === "benched" ? "secondary" : "warning"} text={team.status === "awaiting-evaluation" ? "dark" : undefined}>
                                    {team.status === "published" ? "Published" : team.status === "benched" ? "Benched" : "Awaiting evaluation"}
                                </Badge>
                                {team.evaluationRaces > 0 && <span>{(100 * team.teamWins / team.evaluationRaces).toFixed(1)}% team wins <span className="text-secondary">({team.evaluationRaces.toLocaleString("en-US")} races)</span></span>}
                                {team.evaluationDate && <span className="small text-secondary">Last evaluated {team.evaluationDate.slice(0, 10)}</span>}
                                {team.status === "awaiting-evaluation" && team.firstCapturedAt && <span className="small text-secondary">First seen {new Date(team.firstCapturedAt).toLocaleString("en-US")}</span>}
                                {team.status === "awaiting-evaluation" && team.lastCapturedAt && <span className="small text-secondary">Last seen {new Date(team.lastCapturedAt).toLocaleString("en-US")}</span>}
                            </div>
                            {team.benchReason && <p className="small mt-2 mb-0">{team.benchReason}</p>}
                            <div className="sim-performer-team account-captured-lineup">{team.members.map((m, i) => <TeamMember key={i} member={m} />)}</div>
                        </section>)}</div>}
        {result && <PaginationControls currentPage={page} totalItems={result.total} pageSize={result.pageSize} disabled={loading} onPageChange={setPage} />}
    </Card.Body></Card>;
}
