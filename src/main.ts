import './style.css';
import { colorTab } from './ui/colorTab';
import { mountShell } from './ui/shell';

const testMode = new URLSearchParams(location.search).has('test');

mountShell(document.getElementById('app')!, {
  analyzer: { analyze: async () => null },
  tabs: { color: colorTab },
  testMode,
});
