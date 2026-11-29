export const prerender = false;

type Monitor = { id: number };
type StatusPage = { publicGroupList: { monitorList: Monitor[] }[] };
type Heartbeat = { status: number };
type HeartbeatData = { heartbeatList: Record<string, Heartbeat[]> };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isStatusPage(value: unknown): value is StatusPage {
	return isRecord(value) &&
		Array.isArray(value.publicGroupList) &&
		value.publicGroupList.every((group) =>
			isRecord(group) &&
			Array.isArray(group.monitorList) &&
			group.monitorList.every((monitor) =>
				isRecord(monitor) && typeof monitor.id === 'number'
			)
		);
}

function isHeartbeatData(value: unknown): value is HeartbeatData {
	return isRecord(value) &&
		isRecord(value.heartbeatList) &&
		Object.values(value.heartbeatList).every((records) =>
			Array.isArray(records) &&
			records.every((record) =>
				isRecord(record) && typeof record.status === 'number'
			)
		);
}

export async function GET() {
	try {
		const [statusResponse, heartbeatResponse] = await Promise.all([
			fetch('https://internal-status.tsoris.com/api/status-page/default', {
				headers: { Accept: 'application/json' },
			}),
			fetch('https://internal-status.tsoris.com/api/status-page/heartbeat/default', {
				headers: { Accept: 'application/json' },
			}),
		]);

		if (!statusResponse.ok) {
			throw new Error(`Status page request failed (${statusResponse.status})`);
		}
		if (!heartbeatResponse.ok) {
			throw new Error(`Heartbeat request failed (${heartbeatResponse.status})`);
		}

		const [statusJson, heartbeatJson]: [unknown, unknown] = await Promise.all([
			statusResponse.json(),
			heartbeatResponse.json(),
		]);

		if (!isStatusPage(statusJson)) {
			throw new Error('Status page returned an unexpected response');
		}
		if (!isHeartbeatData(heartbeatJson)) {
			throw new Error('Heartbeat API returned an unexpected response');
		}

		const monitors = statusJson.publicGroupList.flatMap((group) => group.monitorList);
		const latestStatuses = monitors.map(
			(monitor) => heartbeatJson.heartbeatList[String(monitor.id)]?.at(-1)?.status,
		);
		const status = latestStatuses.includes(0)
			? 'issue'
			: latestStatuses.length > 0 && latestStatuses.every((code) => code === 1 || code === 3)
				? 'operational'
				: 'checking';
		const label = status === 'issue'
			? 'Service disruption'
			: status === 'operational'
				? 'All systems operational'
				: 'Checking system status';

		return Response.json(
			{ status, label },
			{ headers: { 'Cache-Control': 'no-store, max-age=0' } },
		);
	} catch (error) {
		console.error('Unable to load current system status', error);
		return Response.json(
			{ status: 'unavailable', label: 'Status unavailable' },
			{ status: 502, headers: { 'Cache-Control': 'no-store, max-age=0' } },
		);
	}
}
