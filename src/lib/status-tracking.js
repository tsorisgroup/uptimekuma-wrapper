// @ts-check

/**
 * Loads and validates the status page and heartbeat data used by the dashboard.
 * Configure STATUS_PAGE_API_BASE_URL in .env with the status API base URL.
 *
 * @typedef {{ id: number, name: string }} Monitor
 * @typedef {{ status: number, time: string }} Heartbeat
 * @typedef {{ autoRefreshInterval?: number }} StatusPageConfig
 * @typedef {{ config?: StatusPageConfig, publicGroupList: { name: string, monitorList: Monitor[] }[] }} StatusPage
 * @typedef {{ heartbeatList: Record<string, Heartbeat[]> }} HeartbeatData
 * @typedef {Monitor & { group: string, latest?: Heartbeat }} TrackedMonitor
 */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
	return typeof value === 'object' && value !== null;
}

/** @param {unknown} value @returns {value is StatusPage} */
function isStatusPage(value) {
	if (!isRecord(value) || !Array.isArray(value.publicGroupList)) return false;
	const validRefreshInterval = value.config === undefined ||
		(isRecord(value.config) &&
			(value.config.autoRefreshInterval === undefined ||
				(typeof value.config.autoRefreshInterval === 'number' &&
					Number.isFinite(value.config.autoRefreshInterval))));
	const validGroups = value.publicGroupList.every((group) =>
		isRecord(group) &&
		typeof group.name === 'string' &&
		Array.isArray(group.monitorList) &&
		group.monitorList.every((monitor) =>
			isRecord(monitor) && typeof monitor.id === 'number' && typeof monitor.name === 'string'
		)
	);
	return validGroups && validRefreshInterval;
}

/** @param {unknown} value @returns {value is HeartbeatData} */
function isHeartbeatData(value) {
	if (!isRecord(value) || !isRecord(value.heartbeatList)) return false;
	return Object.values(value.heartbeatList).every((records) =>
		Array.isArray(records) &&
		records.every((record) =>
			isRecord(record) && typeof record.status === 'number' && typeof record.time === 'string'
		)
	);
}

/**
 * @param {string | undefined} configuredBaseUrl
 */
export async function loadStatusTracking(configuredBaseUrl) {
	if (!configuredBaseUrl?.trim()) {
		throw new Error('STATUS_PAGE_API_BASE_URL must be set in the environment');
	}

	const apiBaseUrl = new URL(`${configuredBaseUrl.replace(/\/+$/, '')}/`);
	// Keep both API endpoints relative to one configurable base URL.
	const statusUrl = new URL('default', apiBaseUrl);
	const heartbeatUrl = new URL('heartbeat/default', apiBaseUrl);
	const [statusResponse, heartbeatResponse] = await Promise.all([
		fetch(statusUrl, { headers: { Accept: 'application/json' } }),
		fetch(heartbeatUrl, { headers: { Accept: 'application/json' } }),
	]);

	if (!statusResponse.ok) throw new Error(`Status page request failed (${statusResponse.status})`);
	if (!heartbeatResponse.ok) throw new Error(`Heartbeat request failed (${heartbeatResponse.status})`);

	const [statusJson, heartbeatJson] = await Promise.all([
		statusResponse.json(),
		heartbeatResponse.json(),
	]);
	if (!isStatusPage(statusJson)) throw new Error('Status page returned an unexpected response');
	if (!isHeartbeatData(heartbeatJson)) throw new Error('Heartbeat API returned an unexpected response');

	/** @type {TrackedMonitor[]} */
	const monitors = statusJson.publicGroupList.flatMap((group) =>
		group.monitorList.map((monitor) => ({
			...monitor,
			group: group.name,
			latest: heartbeatJson.heartbeatList[String(monitor.id)]?.at(-1),
		}))
	);

	return {
		monitors,
		refreshIntervalSeconds: Math.max(30, statusJson.config?.autoRefreshInterval ?? 300),
	};
}
