import { useEffect, useState } from 'react';
import { formatMoney, khr, usd } from '@cafe-pos/shared';

type ServerStatus = 'checking' | 'online' | 'offline';

const statusText: Record<ServerStatus, { icon: string; km: string; en: string }> = {
  checking: { icon: '…', km: 'កំពុងពិនិត្យ', en: 'Checking' },
  online: { icon: '✓', km: 'មានអ៊ីនធឺណិត', en: 'Online' },
  offline: { icon: '⨯', km: 'គ្មានអ៊ីនធឺណិត', en: 'Offline' },
};

export function App() {
  const [status, setStatus] = useState<ServerStatus>('checking');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json() as Promise<{ status: string }>)
      .then((body) => setStatus(body.status === 'ok' ? 'online' : 'offline'))
      .catch(() => setStatus('offline'));
  }, []);

  const s = statusText[status];

  return (
    <main className="page">
      <header className="title">
        <h1 className="km">ប្រព័ន្ធលក់ហាងកាហ្វេ</h1>
        <p className="en">Café POS: project setup</p>
      </header>

      {/* Every status has an icon and a word, never color alone. */}
      <p className={`status status-${status}`} role="status" data-testid="server-status">
        <span aria-hidden="true">{s.icon}</span> <span className="km">{s.km}</span>{' '}
        <span className="en">{s.en}</span>
      </p>

      <section className="bands" aria-label="Category colors">
        <div className="band coffee">
          <span className="km">កាហ្វេ</span>
          <span className="en">Coffee</span>
        </div>
        <div className="band tea">
          <span className="km">តែ</span>
          <span className="en">Tea</span>
        </div>
        <div className="band fruit">
          <span className="km">ផ្លែឈើ</span>
          <span className="en">Fruit</span>
        </div>
        <div className="band food">
          <span className="km">អាហារ</span>
          <span className="en">Food</span>
        </div>
      </section>

      <p className="sample" data-testid="sample-price">
        {formatMoney(usd(250))} / {formatMoney(khr(10000))}
      </p>
    </main>
  );
}
