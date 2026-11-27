import { useEffect } from 'react';
import { Alert, Empty, Progress, Space, Table, Tag, Typography } from 'antd';
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { ErrorState } from '../components/ErrorState';
import { PageHeader } from '../components/PageHeader';
import { StatusText } from '../components/StatusText';
import { AssetLogo, ChainLogo } from '../components/Web3Logo';
import { useApiQuery } from '../hooks/useApiQuery';
import type { PageResponse } from '../types/pagination';
import { compareDecimals, formatAmount, formatDate, sumDecimals } from '../utils/format';
import { useI18n } from '../i18n';

type AssetRow = {
  chain: string;
  assetSymbol: string;
  nativeAsset: boolean;
  availableBalance: string | number;
  lockedBalance: string | number;
  totalBalance: string | number;
  addressCount: number;
  usdPrice?: string | number;
  valueUsd?: string | number;
  priceSource?: string;
  priceObservedAt?: string;
};

type AssetDashboard = {
  asOf: string;
  displayCurrency: string;
  totalValueUsd: string | number;
  unpricedAssetCount: number;
  oldestPriceObservedAt?: string;
  assets: AssetRow[];
  bySymbol: Array<unknown>;
  reorgDeficits: Array<{
    id: string;
    custodyAddressId: string;
    chain: string;
    assetSymbol: string;
    deficitAmount: string | number;
    recoveredAmount: string | number;
    outstandingAmount: string | number;
    createdAt: string;
  }>;
};

type AssetSummary = {
  key: string;
  assetSymbol: string;
  kind: 'NATIVE' | 'TOKEN';
  chains: string[];
  availableBalance: string;
  lockedBalance: string;
  totalBalance: string;
  valueUsd?: string;
  addressCount: number;
  details: AssetRow[];
};

type WebhookRow = {
  id: string;
  name: string;
  url: string;
  status: string;
  successRate24h?: number;
  lastDeliveryAt?: string;
};

type TransferRow = {
  id: string;
  chain: string;
  assetSymbol: string;
  amount: string | number;
  status: string;
  createdAt: string;
};

type OverviewData = {
  dashboard: AssetDashboard;
  webhooks: WebhookRow[];
  recent: Array<TransferRow & { kind: 'Deposit' | 'Withdrawal' }>;
  onboarding?: OnboardingStatus;
};

type OnboardingStatus = {
  chainOpened: boolean;
  apiKeyConfigured: boolean;
  webhookConfigured: boolean;
  ipAllowlistConfigured: boolean;
  addressCreated: boolean;
  gasAccountConfigured: boolean;
  gasAccountFunded: boolean;
  completedSteps: number;
  totalSteps: number;
  ready: boolean;
};

const emptyDashboard: AssetDashboard = {
  asOf: '',
  displayCurrency: 'USD',
  totalValueUsd: 0,
  unpricedAssetCount: 0,
  assets: [],
  bySymbol: [],
  reorgDeficits: [],
};

const allocationColors = [
  '#155eef', '#12b76a', '#f79009', '#7a5af8', '#ee46bc',
  '#06aed4', '#f04438', '#6172f3', '#039855', '#dc6803',
];

function displayAssetSymbol(row: AssetRow) {
  if (!row.nativeAsset) return row.assetSymbol;
  if (row.assetSymbol === 'AVAX_C') return 'AVAX';
  if (row.assetSymbol.startsWith('ETH_')) return 'ETH';
  return row.assetSymbol;
}

const onboardingSteps = [
  {
    key: 'chainOpened' as const,
    title: 'Open a chain',
    description: 'Enable each network before using its APIs.',
    to: '/console/chains',
  },
  {
    key: 'apiKeyConfigured' as const,
    title: 'Create an API key',
    description: 'Store the full-access secret securely on your server.',
    to: '/console/api-access',
  },
  {
    key: 'ipAllowlistConfigured' as const,
    title: 'Enforce trusted IPs',
    description: 'Add a CIDR rule before turning enforcement on.',
    to: '/console/api-access',
  },
  {
    key: 'webhookConfigured' as const,
    title: 'Verify a Webhook',
    description: 'Complete the signed challenge-response check.',
    to: '/console/api-access',
  },
  {
    key: 'gasAccountConfigured' as const,
    title: 'Generate a hot withdrawal wallet',
    description: 'Generate the chain wallet used for collection and Gas funding.',
    to: '/console/chains',
  },
  {
    key: 'gasAccountFunded' as const,
    title: 'Fund a chain address',
    description: 'Confirmed native coins are automatically available for network fees.',
    to: '/console/chains',
  },
  {
    key: 'addressCreated' as const,
    title: 'Create a customer address',
    description: 'Test the same address-allocation flow your API will use.',
    to: '/console/addresses',
  },
];

export default function OverviewPage() {
  const session = useSession();
  const { t } = useI18n();
  const query = useApiQuery<OverviewData>(
    async (signal) => {
      if (!session) return { dashboard: emptyDashboard, webhooks: [], recent: [] };
      const [dashboard, webhooks, deposits, withdrawals, onboarding] = await Promise.all([
        api.get<AssetDashboard>('/custody/console/v1/dashboard', signal),
        api.get<WebhookRow[]>('/custody/console/v1/webhooks', signal),
        api.get<PageResponse<TransferRow>>('/custody/console/v1/deposits?limit=5', signal),
        api.get<PageResponse<TransferRow>>('/custody/console/v1/withdrawals?limit=5', signal),
        api.get<OnboardingStatus>('/custody/console/v1/onboarding', signal),
      ]);
      const recent = [
        ...deposits.items.map((row) => ({ ...row, kind: 'Deposit' as const })),
        ...withdrawals.items.map((row) => ({ ...row, kind: 'Withdrawal' as const })),
      ]
        .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 8);
      return { dashboard, webhooks, recent, onboarding };
    },
    [session?.userId],
  );

  useEffect(() => {
    const timer = window.setInterval(query.refetch, 15_000);
    return () => window.clearInterval(timer);
  }, [query.refetch]);

  const assets = query.data?.dashboard.assets ?? [];
  const totalAddresses = assets.reduce((sum, row) => sum + row.addressCount, 0);
  const activeAssets = assets.filter((row) => compareDecimals(row.totalBalance, 0) !== 0).length;
  const degradedWebhooks = (query.data?.webhooks ?? []).filter(
    (row) => row.status !== 'ACTIVE' || (row.successRate24h ?? 100) < 95,
  );
  const assetDetails = [...assets
    .reduce((groups, row) => {
      const symbol = displayAssetSymbol(row);
      const current = groups.get(symbol) ?? [];
      current.push(row);
      groups.set(symbol, current);
      return groups;
    }, new Map<string, AssetRow[]>())]
    .map(([assetSymbol, details]): AssetSummary => {
      const priced = details.filter((row) => row.valueUsd !== null && row.valueUsd !== undefined);
      return {
        key: `asset:${assetSymbol}`,
        assetSymbol,
        kind: details.every((row) => row.nativeAsset) ? 'NATIVE' : 'TOKEN',
        chains: [...new Set(details.map((row) => row.chain))],
        availableBalance: sumDecimals(details.map((row) => row.availableBalance)),
        lockedBalance: sumDecimals(details.map((row) => row.lockedBalance)),
        totalBalance: sumDecimals(details.map((row) => row.totalBalance)),
        valueUsd: priced.length
          ? sumDecimals(priced.map((row) => row.valueUsd))
          : undefined,
        addressCount: details.reduce((sum, row) => sum + row.addressCount, 0),
        details,
      };
    })
    .toSorted((a, b) => a.assetSymbol.localeCompare(b.assetSymbol));
  const allocationAssets = assetDetails.filter((asset) => compareDecimals(asset.totalBalance, 0) > 0);
  const useUsdAllocation = allocationAssets.length > 0
    && allocationAssets.every((asset) => asset.valueUsd !== undefined && compareDecimals(asset.valueUsd, 0) > 0);
  const chartAssets = allocationAssets
    .map((asset, index) => ({
      ...asset,
      color: allocationColors[index % allocationColors.length],
      weight: Number(useUsdAllocation ? asset.valueUsd! : asset.totalBalance),
    }));
  const totalChartWeight = chartAssets.reduce((sum, asset) => sum + asset.weight, 0);
  let chartCursor = 0;
  const chartGradient = chartAssets.map((asset) => {
    const start = chartCursor;
    chartCursor += totalChartWeight > 0 ? asset.weight / totalChartWeight * 100 : 0;
    return `${asset.color} ${start}% ${chartCursor}%`;
  }).join(', ');

  return (
    <div className="page-stack">
      <PageHeader
        title={t('Asset overview')}
        description={t('Consolidated balances and activity across every configured chain.')}
      />
      <ErrorState message={query.error} onRetry={query.refetch} />

      {(query.data?.dashboard.reorgDeficits ?? []).length > 0 ? (
        <Alert
          showIcon
          type="error"
          title={t('Deposit reorg adjustment in progress')}
          description={(
            <Space direction="vertical" size={4}>
              <span>{t('A previously credited deposit left the canonical chain. Withdrawals from the affected address remain paused until the balance is restored.')}</span>
              {(query.data?.dashboard.reorgDeficits ?? []).map((deficit) => (
                <span key={deficit.id}>
                  {deficit.chain} · {formatAmount(deficit.outstandingAmount)} {deficit.assetSymbol}
                </span>
              ))}
              <Link to="/console/deposits">{t('View affected deposits')}</Link>
            </Space>
          )}
        />
      ) : null}

      {query.data?.onboarding ? (
        <section className="data-panel onboarding-panel">
          <div className="onboarding-heading">
            <div>
              <span className="eyebrow">{t('Tenant activation')}</span>
              <h2>{t(query.data.onboarding.ready ? 'Ready for integration' : 'Finish your setup')}</h2>
              <p>
                {t('Complete each operational control before sending production traffic.')}
              </p>
            </div>
            <div className="onboarding-progress">
              <Progress
                type="circle"
                size={76}
                percent={Math.round(
                  query.data.onboarding.completedSteps
                    / query.data.onboarding.totalSteps * 100,
                )}
              />
            </div>
          </div>
          <div className="onboarding-steps">
            {onboardingSteps.map((step) => {
              const complete = query.data?.onboarding?.[step.key] === true;
              return (
                <Link
                  key={step.key}
                  to={step.to}
                  className={`onboarding-step${complete ? ' complete' : ''}`}
                >
                  {complete
                    ? <CheckCircleFilled aria-hidden />
                    : <ClockCircleOutlined aria-hidden />}
                  <span>
                    <strong>{t(step.title)}</strong>
                    <small>{t(step.description)}</small>
                  </span>
                  <ArrowRightOutlined aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="overview-band" aria-label={t('Tenant asset summary')}>
          <div>
            <span>{t('Total asset value')}</span>
            <strong>${formatAmount(query.data?.dashboard.totalValueUsd ?? 0)}</strong>
            <small>{t('Live ledger, USD snapshot')}</small>
          </div>
          <div>
            <span>{t('Assets with balance')}</span>
            <strong>{activeAssets}</strong>
            <small>{t('Across enabled networks')}</small>
          </div>
          <div>
            <span>{t('Funded address links')}</span>
            <strong>{totalAddresses}</strong>
            <small>{t('Distinct custody mappings')}</small>
          </div>
      </section>

      <section className="data-panel asset-allocation-panel">
        <div className="panel-heading">
          <div>
            <h2>{t('Asset allocation')}</h2>
            <p>{t('Share of every funded currency across all enabled chains.')}</p>
          </div>
        </div>
        {chartAssets.length ? (
          <div className="asset-allocation-content">
            <div
              className="asset-allocation-chart"
              style={{ background: `conic-gradient(${chartGradient})` }}
              role="img"
              aria-label={t('Asset allocation chart')}
            >
              <div className="asset-allocation-center">
                <strong>{chartAssets.length}</strong>
                <span>{t('Currencies')}</span>
              </div>
            </div>
            <div className="asset-allocation-list">
              {chartAssets.map((asset) => {
                const percentage = totalChartWeight > 0
                  ? asset.weight / totalChartWeight * 100
                  : 0;
                return (
                  <div key={asset.key} className="asset-allocation-row">
                    <span className="allocation-swatch" style={{ background: asset.color }} />
                    <AssetLogo symbol={asset.assetSymbol} size={28} />
                    <div>
                      <strong>{asset.assetSymbol}</strong>
                      <small>{percentage.toFixed(2)}%</small>
                    </div>
                    <div className="allocation-amount">
                      <strong>{formatAmount(asset.totalBalance)} {asset.assetSymbol}</strong>
                      {asset.valueUsd !== undefined
                        ? <small>${formatAmount(asset.valueUsd)}</small>
                        : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <Empty description={t('No funded assets yet')} />
        )}
      </section>

      <section className="data-panel asset-details-panel">
        <div className="panel-heading">
          <div>
            <h2>{t('Asset details')}</h2>
            <p>{t('Assets are consolidated by currency. Expand an asset to view balances by chain.')}</p>
          </div>
        </div>
        <Table<AssetSummary>
          rowKey="key"
          loading={query.loading}
          dataSource={assetDetails}
          pagination={{ pageSize: 12, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty description={t('No tenant assets enabled yet')} /> }}
          scroll={{ x: 1000 }}
          expandable={{
            rowExpandable: (row) => row.kind === 'TOKEN' || row.details.length > 1,
            expandRowByClick: true,
            expandedRowRender: (row) => (
              <Table<AssetRow>
                rowKey={(detail) => `${detail.chain}:${detail.assetSymbol}`}
                size="small"
                pagination={false}
                dataSource={row.details}
                columns={[
                  {
                    title: t('Chain'),
                    render: (_, detail) => (
                      <Space><ChainLogo chain={detail.chain} size={22} />{detail.chain}</Space>
                    ),
                  },
                  {
                    title: t('Total balance'),
                    align: 'right',
                    render: (_, detail) => `${formatAmount(detail.totalBalance)} ${row.assetSymbol}`,
                  },
                  {
                    title: t('Available'),
                    align: 'right',
                    render: (_, detail) => `${formatAmount(detail.availableBalance)} ${row.assetSymbol}`,
                  },
                  {
                    title: t('Locked'),
                    align: 'right',
                    render: (_, detail) => `${formatAmount(detail.lockedBalance)} ${row.assetSymbol}`,
                  },
                  {
                    title: t('USD value'),
                    dataIndex: 'valueUsd',
                    align: 'right',
                    render: (value) => value === null || value === undefined
                      ? '—' : `$${formatAmount(value)}`,
                  },
                ]}
              />
            ),
          }}
          columns={[
            {
              title: t('Asset'),
              width: 220,
              render: (_, row) => (
                <Space>
                  <AssetLogo symbol={row.assetSymbol} size={30} />
                  <Typography.Text strong>{row.assetSymbol}</Typography.Text>
                  <Tag color={row.kind === 'TOKEN' ? 'blue' : 'default'}>
                    {t(row.kind === 'TOKEN' ? 'Token' : 'Native asset')}
                  </Tag>
                </Space>
              ),
            },
            {
              title: t('Chains'),
              dataIndex: 'chains',
              render: (chains: string[]) => (
                <Space size={[4, 4]} wrap>
                  {chains.map((chain) => <Tag key={chain}>{chain}</Tag>)}
                </Space>
              ),
            },
            {
              title: t('Total balance'),
              align: 'right',
              sorter: (a, b) => compareDecimals(a.totalBalance, b.totalBalance),
              render: (_, row) => `${formatAmount(row.totalBalance)} ${row.assetSymbol}`,
            },
            {
              title: t('USD value'),
              dataIndex: 'valueUsd',
              align: 'right',
              render: (value) => value === undefined ? '—' : `$${formatAmount(value)}`,
            },
            {
              title: t('Available'),
              align: 'right',
              render: (_, row) => `${formatAmount(row.availableBalance)} ${row.assetSymbol}`,
            },
            {
              title: t('Locked'),
              align: 'right',
              render: (_, row) => `${formatAmount(row.lockedBalance)} ${row.assetSymbol}`,
            },
            { title: t('Addresses'), dataIndex: 'addressCount', align: 'right' },
          ]}
        />
      </section>

      <div className="overview-grid">
          <section className="data-panel">
            <div className="panel-heading">
              <h2>{t('Recent custody activity')}</h2>
              <Link to="/console/deposits">{t('View records')} <ArrowRightOutlined /></Link>
            </div>
            <Table
              rowKey="id"
              size="small"
              loading={query.loading}
              dataSource={query.data?.recent ?? []}
              pagination={false}
              locale={{ emptyText: <Empty description={t('No custody activity yet')} /> }}
              columns={[
                { title: t('Type'), dataIndex: 'kind', render: (value: string) => t(value) },
                { title: t('Network'), dataIndex: 'chain' },
                {
                  title: t('Amount'),
                  render: (_, row) => `${formatAmount(row.amount)} ${row.assetSymbol}`,
                },
                { title: t('Status'), dataIndex: 'status', render: (value) => <StatusText value={value} /> },
                { title: t('Time'), dataIndex: 'createdAt', render: formatDate },
              ]}
            />
          </section>
          <section className="data-panel">
            <div className="panel-heading">
              <h2>{t('Webhook health')}</h2>
              <Link to="/console/api-access"><LinkOutlined /> {t('Manage developer access')}</Link>
            </div>
            {degradedWebhooks.length ? (
              <Alert
                showIcon
                type="warning"
                title={t('{count} webhook endpoints need attention', { count: degradedWebhooks.length })}
              />
            ) : null}
            <Table<WebhookRow>
              rowKey="id"
              size="small"
              loading={query.loading}
              dataSource={query.data?.webhooks ?? []}
              pagination={false}
              locale={{ emptyText: <Empty description={t('No webhook endpoint configured')} /> }}
              columns={[
                { title: t('Endpoint'), dataIndex: 'name' },
                { title: t('Status'), dataIndex: 'status', render: (value) => <StatusText value={value} /> },
                {
                  title: t('Success (24h)'),
                  dataIndex: 'successRate24h',
                  render: (value?: number) => value === null || value === undefined ? '—' : `${value.toFixed(1)}%`,
                },
                { title: t('Last delivery'), dataIndex: 'lastDeliveryAt', render: formatDate },
              ]}
            />
          </section>
      </div>
    </div>
  );
}
