import { PortfolioTabs } from '@/components/dash/PortfolioTabs';

export default function PortfolioLayout({ children }: LayoutProps<'/portfolio'>) {
  return (
    <div className="px-4 sm:px-6 xl:px-10 pb-16">
      <PortfolioTabs />
      {children}
    </div>
  );
}
