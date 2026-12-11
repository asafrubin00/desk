# Verification against original filings

Generated 2026-09-27 by `scripts/verify-filings.mts`. Each figure the app reads from SEC XBRL data was searched for in the
text of the filing document it links to, printed as the filing prints it (USD millions; EPS in dollars; negatives in parentheses), within 400 characters after the
expected line-item wording. This checks the XBRL extraction and the source links against what a reader sees in the filing.

| Company | Item | Value | Period | Result |
|---|---|---|---|---|
| MSFT | Revenue FY2026 | 331,839 | 2025-07-01 → 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | Net income FY2026 | 133,749 | 2025-07-01 → 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | Diluted EPS FY2026 | $17.95 | 2025-07-01 → 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | Operating cash flow FY2026 | 182,935 | 2025-07-01 → 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | Capex FY2026 | 115,948 | 2025-07-01 → 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | Cash at 2026-06-30 | 20,935 | 2026-06-30 | ✅ found in [10-K filed 2026-07-29](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm) |
| MSFT | TTM operating cash flow | 182,935 | latest-fiscal-year | The latest reported period is the fiscal year ended 2026-06-30; no interim report has been filed since, so the trailing twelve months are that fiscal year. |
| AAPL | Revenue FY2025 | 416,161 | 2024-09-29 → 2025-09-27 | ✅ found in [10-K filed 2025-10-31](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) |
| AAPL | Net income FY2025 | 112,010 | 2024-09-29 → 2025-09-27 | ✅ found in [10-K filed 2025-10-31](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) |
| AAPL | Diluted EPS FY2025 | $7.46 | 2024-09-29 → 2025-09-27 | ✅ found in [10-K filed 2025-10-31](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) |
| AAPL | Operating cash flow FY2025 | 111,482 | 2024-09-29 → 2025-09-27 | ✅ found in [10-K filed 2025-10-31](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) |
| AAPL | Capex FY2025 | 12,715 | 2024-09-29 → 2025-09-27 | ✅ found in [10-K filed 2025-10-31](https://www.sec.gov/Archives/edgar/data/320193/000032019325000079/aapl-20250927.htm) |
| AAPL | Cash at 2026-06-27 | 39,544 | 2026-06-27 | ✅ found in [10-Q filed 2026-07-31](https://www.sec.gov/Archives/edgar/data/320193/000032019326000020/aapl-20260627.htm) |
| AAPL | YTD operating cash flow (for TTM) | 116,996 | 2025-09-28 → 2026-06-27 | ✅ found in [10-Q filed 2026-07-31](https://www.sec.gov/Archives/edgar/data/320193/000032019326000020/aapl-20260627.htm) |
| AAPL | Prior-year YTD operating cash flow | 81,754 | 2024-09-29 → 2025-06-28 | ✅ found in [10-Q filed 2026-07-31](https://www.sec.gov/Archives/edgar/data/320193/000032019326000020/aapl-20260627.htm) |
| AAPL | TTM operating cash flow = 111,482 + 116,996 − 81,754 | 146,724 | to 2026-06-27 | calculated from the three filed figures above |
| COST | Revenue FY2025 | 275,235 | 2024-09-02 → 2025-08-31 | ✅ found in [10-K filed 2025-10-08](https://www.sec.gov/Archives/edgar/data/909832/000090983225000101/cost-20250831.htm) |
| COST | Net income FY2025 | 8,099 | 2024-09-02 → 2025-08-31 | ✅ found in [10-K filed 2025-10-08](https://www.sec.gov/Archives/edgar/data/909832/000090983225000101/cost-20250831.htm) |
| COST | Diluted EPS FY2025 | $18.21 | 2024-09-02 → 2025-08-31 | ✅ found in [10-K filed 2025-10-08](https://www.sec.gov/Archives/edgar/data/909832/000090983225000101/cost-20250831.htm) |
| COST | Operating cash flow FY2025 | 13,335 | 2024-09-02 → 2025-08-31 | ✅ found in [10-K filed 2025-10-08](https://www.sec.gov/Archives/edgar/data/909832/000090983225000101/cost-20250831.htm) |
| COST | Capex FY2025 | 5,498 | 2024-09-02 → 2025-08-31 | ✅ found in [10-K filed 2025-10-08](https://www.sec.gov/Archives/edgar/data/909832/000090983225000101/cost-20250831.htm) |
| COST | Cash at 2026-05-10 | 18,946 | 2026-05-10 | ✅ found in [10-Q filed 2026-06-03](https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/cost-20260510.htm) |
| COST | YTD operating cash flow (for TTM) | 11,133 | 2025-09-01 → 2026-05-10 | ✅ found in [10-Q filed 2026-06-03](https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/cost-20260510.htm) |
| COST | Prior-year YTD operating cash flow | 9,468 | 2024-09-02 → 2025-05-11 | ✅ found in [10-Q filed 2026-06-03](https://www.sec.gov/Archives/edgar/data/909832/000090983226000051/cost-20260510.htm) |
| COST | TTM operating cash flow = 13,335 + 11,133 − 9,468 | 15,000 | to 2026-05-10 | calculated from the three filed figures above |
| RIVN | Revenue FY2025 | 5,387 | 2025-01-01 → 2025-12-31 | ✅ found in [10-K filed 2026-02-12](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000008/rivn-20251231.htm) |
| RIVN | Net income FY2025 | −3,646 | 2025-01-01 → 2025-12-31 | ✅ found in [10-K filed 2026-02-12](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000008/rivn-20251231.htm) |
| RIVN | Diluted EPS FY2025 | −$3.07 | 2025-01-01 → 2025-12-31 | ✅ found in [10-K filed 2026-02-12](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000008/rivn-20251231.htm) |
| RIVN | Operating cash flow FY2025 | −779 | 2025-01-01 → 2025-12-31 | ✅ found in [10-K filed 2026-02-12](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000008/rivn-20251231.htm) |
| RIVN | Capex FY2025 | 1,710 | 2025-01-01 → 2025-12-31 | ✅ found in [10-K filed 2026-02-12](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000008/rivn-20251231.htm) |
| RIVN | Cash at 2026-06-30 | 3,592 | 2026-06-30 | ✅ found in [10-Q filed 2026-07-30](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000054/rivn-20260630.htm) |
| RIVN | YTD operating cash flow (for TTM) | −1,190 | 2026-01-01 → 2026-06-30 | ✅ found in [10-Q filed 2026-07-30](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000054/rivn-20260630.htm) |
| RIVN | Prior-year YTD operating cash flow | −124 | 2025-01-01 → 2025-06-30 | ✅ found in [10-Q filed 2026-07-30](https://www.sec.gov/Archives/edgar/data/1874178/000187417826000054/rivn-20260630.htm) |
| RIVN | TTM operating cash flow = (779) + (1,190) − (124) | (1,845) | to 2026-06-30 | calculated from the three filed figures above |

