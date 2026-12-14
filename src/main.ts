import './style.css';
import { mountShell } from './ui/shell';

const testMode = new URLSearchParams(location.search).has('test');

mountShell(document.getElementById('app')!, {
  analyzer: { analyze: async () => null },
  testMode,
});
