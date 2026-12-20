import React from 'react';
import { RefreshCw, Home } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Dulzara ErrorBoundary caught an error:', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FCF8FA] flex items-center justify-center p-5 text-[#592B40]">
          <div className="max-w-md w-full bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 shadow-lg p-7 sm:p-8 text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/60 flex items-center justify-center text-[#A84B68] text-2xl font-serif">
              ✦
            </div>
            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40]">
                Algo salió un poquito fuera de lugar
              </h1>
              <p className="text-sm text-[#7A4E63] leading-relaxed">
                Tuvimos un pequeño inconveniente al cargar esta pantalla. Recarga la página y todo volverá a funcionar normalmente.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="btn-dulzara-primary w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span className="leading-none">Recargar tienda</span>
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="btn-dulzara-secondary w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-full text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Home className="w-4 h-4 text-[#A84B68] shrink-0" />
                <span className="leading-none">Ir al inicio</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
