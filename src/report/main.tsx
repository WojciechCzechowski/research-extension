import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../sidepanel/panel.css';
import { ReportPage } from './ReportPage';
import './report.css';

const root = document.getElementById('root');
if (!root) throw new Error('Report page root element is missing');

// The page is opened from the panel as report/index.html?run=<id>.
const runId = new URLSearchParams(window.location.search).get('run');

createRoot(root).render(
  <StrictMode>
    <ReportPage runId={runId} />
  </StrictMode>,
);
