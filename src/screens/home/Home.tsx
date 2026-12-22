import { Page } from '../../ui/Shell';
import { DashboardSection } from './Dashboard';
import { System } from './System';

export function Home() {
  return (
    <Page title="Home">
      <h1>Home</h1>
      <System />
      <DashboardSection />
    </Page>
  );
}
