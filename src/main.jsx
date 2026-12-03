// 앱 시작점: index.html 의 <div id="root"> 에 App 을 그림
import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import GuardianLinkPage, { tokenFromPath } from './screens/GuardianLinkPage';
import { registerServiceWorker } from './lib/pwa';
import { applyTheme } from './lib/theme';
import './styles.css';

applyTheme(); // 화면을 그리기 전에 밝은/어두운 화면을 정함 (그리고 나서 바꾸면 잠깐 깜빡임)

// 화면을 그리다 오류가 나도 빈 화면 대신 안내를 보여줌
class ErrorBoundary extends React.Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err) { console.error(err); }
  render() {
    if (this.state.err) {
      return (
        <div className="boot">
          <b>화면 표시 중 오류 발생</b>
          <span className="mono small">{String(this.state.err.message || this.state.err)}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => this.setState({ err: null })}>다시 그리기</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// "처음부터 다시" 를 누르면 key 를 바꿔 App 을 새로 만듦
// 주소가 /s/{token} 이면 보호자 링크 → 로그인·시연 도구 없이 보호자 조회 화면만 보여줌 (구현설계서 7.3)
function Root() {
  const [k, setK] = useState(0);
  if (window.location.pathname.startsWith('/s/')) {
    return (
      <ErrorBoundary>
        <div className="stage"><div className="phone"><div className="screen-wrap">
          <GuardianLinkPage token={tokenFromPath(window.location.pathname)} />
        </div></div></div>
      </ErrorBoundary>
    );
  }
  return <ErrorBoundary key={k}><App key={k} onReset={() => setK(x => x + 1)} /></ErrorBoundary>;
}

ReactDOM.createRoot(document.getElementById('root')).render(<Root />);
registerServiceWorker(); // 홈 화면 설치용 서비스 워커 (배포 빌드에서만)
