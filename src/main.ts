import './style.css';
import type { PersonAnalyzer } from './person/analyzer';
import { createMediapipeAnalyzer } from './person/mediapipe';
import { colorTab } from './ui/colorTab';
import { mosaicTab } from './ui/mosaicTab';
import { personTab } from './ui/personTab';
import { registerOffline } from './offline';
import { mountShell } from './ui/shell';

const testMode = new URLSearchParams(location.search).has('test');

let analyzer: PersonAnalyzer;
if (testMode) {
  // End-to-end tests swap in a fake so no AI model has to load.
  const { createFakeAnalyzer } = await import('./person/fakeAnalyzer');
  const fake = createFakeAnalyzer();
  (window as unknown as { __fakePerson: unknown }).__fakePerson = fake;
  analyzer = fake;
} else {
  analyzer = createMediapipeAnalyzer();
}

mountShell(document.getElementById('app')!, {
  analyzer,
  tabs: { person: personTab, color: colorTab, mosaic: mosaicTab },
  testMode,
});

if (import.meta.env.PROD && !testMode) {
  registerOffline().catch((err) => console.error('offline setup failed', err));
}
