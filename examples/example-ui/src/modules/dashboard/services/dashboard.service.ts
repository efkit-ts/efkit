export class DashboardService {
  stats() {
    return { uptimeSeconds: Math.round(process.uptime()), nodeVersion: process.version };
  }
}
