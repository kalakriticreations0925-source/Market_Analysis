import type {
  OptionChainResponse,
  OptionChainRow,
  OptionChainSummary,
  OptionDirectoryItem,
  OptionLeg,
} from '../types/market.ts';
import { CATALOG_BY_SYMBOL } from './catalog.ts';
import { getQuote, sanitizeSymbol, searchSymbols } from './marketService.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const EXPIRY_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Pre-warmed NSE/BSE F&O slugs (all other NSE/BSE F&O stocks resolve dynamically via Groww search)
export const INDIAN_OPTION_SLUGS: Record<string, string> = {
  '^NSEI': 'nifty',
  '^NSEBANK': 'nifty-bank',
  '^BSESN': 'sp-bse-sensex',
  '^CNXFIN': 'nifty-financial-services',
  FINNIFTY: 'nifty-financial-services',
  '^NSEMDCP50': 'nifty-midcap-select',
  MIDCPNIFTY: 'nifty-midcap-select',
  BANKEX: 'bse-bankex',
  'RELIANCE.NS': 'reliance-industries-ltd',
  'TCS.NS': 'tata-consultancy-services-ltd',
  'HDFCBANK.NS': 'hdfc-bank-ltd',
  'ICICIBANK.NS': 'icici-bank-ltd',
  'INFY.NS': 'infosys-ltd',
  'BHARTIARTL.NS': 'bharti-airtel-ltd',
  'SBIN.NS': 'state-bank-of-india',
  'ITC.NS': 'itc-ltd',
  'LT.NS': 'larsen-toubro-ltd',
  'HINDUNILVR.NS': 'hindustan-unilever-ltd',
  'TMPV.NS': 'tata-motors-ltd',
  'SUNPHARMA.NS': 'sun-pharmaceutical-industries-ltd',
  'BAJFINANCE.NS': 'bajaj-finance-ltd',
  'MARUTI.NS': 'maruti-suzuki-india-ltd',
  'WIPRO.NS': 'wipro-ltd',
  'TATASTEEL.NS': 'tata-steel-ltd',
  'KOTAKBANK.NS': 'kotak-mahindra-bank-ltd',
  'ADANIENT.NS': 'adani-enterprises-ltd',
  'AXISBANK.NS': 'axis-bank-ltd',
  'TITAN.NS': 'titan-company-ltd',
  'HAL.NS': 'hindustan-aeronautics-ltd',
  'M&M.NS': 'mahindra-mahindra-ltd',
  'M&MFIN.NS': 'mahindra-mahindra-financial-services-ltd',
  'ETERNAL.NS': 'zomato-ltd',
  'ZOMATO.NS': 'zomato-ltd',
};

// Curated directory of popular optionable Indices, Indian NSE F&O Stocks, and US Optionable Stocks/ETFs
export const OPTION_DIRECTORY: OptionDirectoryItem[] = [
  // Indian F&O Indices
  { symbol: '^NSEI', label: 'NIFTY 50', name: 'Nifty 50 Index', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^NSEBANK', label: 'BANKNIFTY', name: 'Nifty Bank Index', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^BSESN', label: 'SENSEX', name: 'BSE Sensex 30 Index', category: 'index', market: 'IN', exchange: 'BSE', sector: 'Index' },
  { symbol: '^CNXFIN', label: 'FINNIFTY', name: 'Nifty Financial Services', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^NSEMDCP50', label: 'MIDCPNIFTY', name: 'Nifty Midcap Select', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },

  // Indian NSE F&O Stocks (Nifty 50 + Active High-Liquidity F&O Equities)
  { symbol: 'RELIANCE.NS', label: 'RELIANCE', name: 'Reliance Industries', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'HDFCBANK.NS', label: 'HDFCBANK', name: 'HDFC Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'ICICIBANK.NS', label: 'ICICIBANK', name: 'ICICI Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'TCS.NS', label: 'TCS', name: 'Tata Consultancy Services', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'INFY.NS', label: 'INFY', name: 'Infosys', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'SBIN.NS', label: 'SBIN', name: 'State Bank of India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'BHARTIARTL.NS', label: 'BHARTIARTL', name: 'Bharti Airtel', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Telecom' },
  { symbol: 'ITC.NS', label: 'ITC', name: 'ITC Ltd', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'LT.NS', label: 'LT', name: 'Larsen & Toubro', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Infrastructure' },
  { symbol: 'AXISBANK.NS', label: 'AXISBANK', name: 'Axis Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'KOTAKBANK.NS', label: 'KOTAKBANK', name: 'Kotak Mahindra Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'BAJFINANCE.NS', label: 'BAJFINANCE', name: 'Bajaj Finance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'BAJAJFINSV.NS', label: 'BAJAJFINSV', name: 'Bajaj Finserv', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'TMPV.NS', label: 'TMPV', name: 'Tata Motors Passenger Vehicles', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'MARUTI.NS', label: 'MARUTI', name: 'Maruti Suzuki India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'M&M.NS', label: 'M&M', name: 'Mahindra & Mahindra', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'BAJAJ-AUTO.NS', label: 'BAJAJ-AUTO', name: 'Bajaj Auto', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'EICHERMOT.NS', label: 'EICHERMOT', name: 'Eicher Motors', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'HEROMOTOCO.NS', label: 'HEROMOTOCO', name: 'Hero MotoCorp', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'TVSMOTOR.NS', label: 'TVSMOTOR', name: 'TVS Motor Company', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'SUNPHARMA.NS', label: 'SUNPHARMA', name: 'Sun Pharmaceutical', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'CIPLA.NS', label: 'CIPLA', name: 'Cipla', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'DRREDDY.NS', label: 'DRREDDY', name: "Dr. Reddy's Laboratories", category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'DIVISLAB.NS', label: 'DIVISLAB', name: "Divi's Laboratories", category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'LUPIN.NS', label: 'LUPIN', name: 'Lupin', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'APOLLOHOSP.NS', label: 'APOLLOHOSP', name: 'Apollo Hospitals', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'HCLTECH.NS', label: 'HCLTECH', name: 'HCL Technologies', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'WIPRO.NS', label: 'WIPRO', name: 'Wipro', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'TECHM.NS', label: 'TECHM', name: 'Tech Mahindra', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'LTIM.NS', label: 'LTIM', name: 'LTIMindtree', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'PERSISTENT.NS', label: 'PERSISTENT', name: 'Persistent Systems', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'COFORGE.NS', label: 'COFORGE', name: 'Coforge', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'HINDUNILVR.NS', label: 'HINDUNILVR', name: 'Hindustan Unilever', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'NESTLEIND.NS', label: 'NESTLEIND', name: 'Nestle India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'BRITANNIA.NS', label: 'BRITANNIA', name: 'Britannia Industries', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'TATACONSUM.NS', label: 'TATACONSUM', name: 'Tata Consumer Products', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'TITAN.NS', label: 'TITAN', name: 'Titan Company', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'TRENT.NS', label: 'TRENT', name: 'Trent', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'DMART.NS', label: 'DMART', name: 'Avenue Supermarts', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'ASIANPAINT.NS', label: 'ASIANPAINT', name: 'Asian Paints', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'ETERNAL.NS', label: 'ETERNAL', name: 'Eternal (Zomato)', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'JIOFIN.NS', label: 'JIOFIN', name: 'Jio Financial Services', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'ADANIENT.NS', label: 'ADANIENT', name: 'Adani Enterprises', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Conglomerate' },
  { symbol: 'ADANIPORTS.NS', label: 'ADANIPORTS', name: 'Adani Ports & SEZ', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Infrastructure' },
  { symbol: 'TATASTEEL.NS', label: 'TATASTEEL', name: 'Tata Steel', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'JSWSTEEL.NS', label: 'JSWSTEEL', name: 'JSW Steel', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'HINDALCO.NS', label: 'HINDALCO', name: 'Hindalco Industries', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'VEDL.NS', label: 'VEDL', name: 'Vedanta', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'NTPC.NS', label: 'NTPC', name: 'NTPC', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Power' },
  { symbol: 'POWERGRID.NS', label: 'POWERGRID', name: 'Power Grid Corp', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Power' },
  { symbol: 'TATAPOWER.NS', label: 'TATAPOWER', name: 'Tata Power', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Power' },
  { symbol: 'ONGC.NS', label: 'ONGC', name: 'Oil & Natural Gas Corp', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'COALINDIA.NS', label: 'COALINDIA', name: 'Coal India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'BPCL.NS', label: 'BPCL', name: 'Bharat Petroleum', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'IOC.NS', label: 'IOC', name: 'Indian Oil Corp', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'GAIL.NS', label: 'GAIL', name: 'GAIL India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'ULTRACEMCO.NS', label: 'ULTRACEMCO', name: 'UltraTech Cement', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Cement' },
  { symbol: 'GRASIM.NS', label: 'GRASIM', name: 'Grasim Industries', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Materials' },
  { symbol: 'HAL.NS', label: 'HAL', name: 'Hindustan Aeronautics', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'BEL.NS', label: 'BEL', name: 'Bharat Electronics', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'MAZDOCK.NS', label: 'MAZDOCK', name: 'Mazagon Dock Shipbuilders', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'DLF.NS', label: 'DLF', name: 'DLF', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'INDIGO.NS', label: 'INDIGO', name: 'InterGlobe Aviation', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Aviation' },
  { symbol: 'IRCTC.NS', label: 'IRCTC', name: 'IRCTC', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'RVNL.NS', label: 'RVNL', name: 'Rail Vikas Nigam', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'IRFC.NS', label: 'IRFC', name: 'Indian Railway Finance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'DIXON.NS', label: 'DIXON', name: 'Dixon Technologies', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Electronics' },
  { symbol: 'POLYCAB.NS', label: 'POLYCAB', name: 'Polycab India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'SIEMENS.NS', label: 'SIEMENS', name: 'Siemens India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'ABB.NS', label: 'ABB', name: 'ABB India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'BHEL.NS', label: 'BHEL', name: 'Bharat Heavy Electricals', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Industrials' },
  { symbol: 'BANKBARODA.NS', label: 'BANKBARODA', name: 'Bank of Baroda', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'PNB.NS', label: 'PNB', name: 'Punjab National Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'CANBK.NS', label: 'CANBK', name: 'Canara Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'INDUSINDBK.NS', label: 'INDUSINDBK', name: 'IndusInd Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'FEDERALBNK.NS', label: 'FEDERALBNK', name: 'Federal Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'IDFCFIRSTB.NS', label: 'IDFCFIRSTB', name: 'IDFC First Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'SHRIRAMFIN.NS', label: 'SHRIRAMFIN', name: 'Shriram Finance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'CHOLAFIN.NS', label: 'CHOLAFIN', name: 'Cholamandalam Investment', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'PFC.NS', label: 'PFC', name: 'Power Finance Corp', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'RECLTD.NS', label: 'RECLTD', name: 'REC Ltd', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'SBILIFE.NS', label: 'SBILIFE', name: 'SBI Life Insurance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Insurance' },
  { symbol: 'HDFCLIFE.NS', label: 'HDFCLIFE', name: 'HDFC Life Insurance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Insurance' },
  { symbol: 'CDSL.NS', label: 'CDSL', name: 'Central Depository Services', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'BSE.NS', label: 'BSE', name: 'BSE Ltd', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'MCX.NS', label: 'MCX', name: 'Multi Commodity Exchange', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'NAUKRI.NS', label: 'NAUKRI', name: 'Info Edge (Naukri)', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'POLICYBZR.NS', label: 'POLICYBZR', name: 'PB Fintech (Policybazaar)', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Fintech' },
  { symbol: 'PAYTM.NS', label: 'PAYTM', name: 'One97 Communications', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Fintech' },
  { symbol: 'SUZLON.NS', label: 'SUZLON', name: 'Suzlon Energy', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Renewables' },

  // US Optionable ETFs & Stocks
  { symbol: 'SPY', label: 'SPY', name: 'SPDR S&P 500 ETF', category: 'index', market: 'US', exchange: 'NYSE ARCA', sector: 'Index ETF' },
  { symbol: 'QQQ', label: 'QQQ', name: 'Invesco QQQ Trust (Nasdaq 100)', category: 'index', market: 'US', exchange: 'NASDAQ', sector: 'Index ETF' },
  { symbol: 'IWM', label: 'IWM', name: 'iShares Russell 2000 ETF', category: 'index', market: 'US', exchange: 'NYSE ARCA', sector: 'Index ETF' },
  { symbol: 'NVDA', label: 'NVDA', name: 'NVIDIA Corp', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Semiconductors' },
  { symbol: 'AAPL', label: 'AAPL', name: 'Apple Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'TSLA', label: 'TSLA', name: 'Tesla Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Auto & AI' },
  { symbol: 'MSFT', label: 'MSFT', name: 'Microsoft Corp', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'AMZN', label: 'AMZN', name: 'Amazon.com Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Consumer Tech' },
  { symbol: 'META', label: 'META', name: 'Meta Platforms Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'GOOGL', label: 'GOOGL', name: 'Alphabet Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'AMD', label: 'AMD', name: 'Advanced Micro Devices', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Semiconductors' },
  { symbol: 'AVGO', label: 'AVGO', name: 'Broadcom Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Semiconductors' },
  { symbol: 'NFLX', label: 'NFLX', name: 'Netflix Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Media' },
  { symbol: 'PLTR', label: 'PLTR', name: 'Palantir Technologies', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Software' },
  { symbol: 'COIN', label: 'COIN', name: 'Coinbase Global', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Fintech' },
  { symbol: 'JPM', label: 'JPM', name: 'JPMorgan Chase', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Banking' },
  { symbol: 'GS', label: 'GS', name: 'Goldman Sachs', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Banking' },
  { symbol: 'BAC', label: 'BAC', name: 'Bank of America', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Banking' },
  { symbol: 'V', label: 'V', name: 'Visa Inc', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Payments' },
  { symbol: 'MA', label: 'MA', name: 'Mastercard Inc', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Payments' },
  { symbol: 'LLY', label: 'LLY', name: 'Eli Lilly & Co', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Pharma' },
  { symbol: 'UNH', label: 'UNH', name: 'UnitedHealth Group', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Healthcare' },
  { symbol: 'JNJ', label: 'JNJ', name: 'Johnson & Johnson', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Healthcare' },
  { symbol: 'WMT', label: 'WMT', name: 'Walmart Inc', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Retail' },
  { symbol: 'COST', label: 'COST', name: 'Costco Wholesale', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Retail' },
  { symbol: 'HD', label: 'HD', name: 'Home Depot', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Retail' },
  { symbol: 'XOM', label: 'XOM', name: 'Exxon Mobil', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Energy' },
  { symbol: 'CVX', label: 'CVX', name: 'Chevron Corp', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Energy' },
  { symbol: 'BA', label: 'BA', name: 'Boeing Co', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Aerospace' },
  { symbol: 'DIS', label: 'DIS', name: 'Walt Disney Co', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Media' },
  { symbol: 'INTC', label: 'INTC', name: 'Intel Corp', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Semiconductors' },
  { symbol: 'ORCL', label: 'ORCL', name: 'Oracle Corp', category: 'stock', market: 'US', exchange: 'NYSE', sector: 'Software' },
];

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface ResolvedIndianSlug {
  slug: string;
  title?: string;
}

interface GrowwSearchItem {
  title?: string;
  search_id?: string;
  nse_scrip_code?: string | null;
  bse_scrip_code?: string | null;
  entity_type?: string;
}

interface GrowwSearchPayload {
  data?: {
    content?: GrowwSearchItem[];
  };
}

const chainCache = new Map<string, CacheEntry<OptionChainResponse>>();
const resolvedSlugCache = new Map<string, CacheEntry<ResolvedIndianSlug | null>>();
let yahooAuthCache: { cookie: string; crumb: string; expiresAt: number } | null = null;

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function isLikelyIndianSymbol(symbol: string): boolean {
  return (
    symbol in INDIAN_OPTION_SLUGS ||
    symbol.endsWith('.NS') ||
    symbol.endsWith('.BO') ||
    symbol.startsWith('^NSE') ||
    symbol.startsWith('^BSE') ||
    symbol.startsWith('^CNX') ||
    symbol.startsWith('^INDIA')
  );
}

async function queryGrowwSearch(query: string, size = 10): Promise<GrowwSearchItem[]> {
  try {
    const url = `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(
      query
    )}&size=${size}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as GrowwSearchPayload;
    return payload?.data?.content ?? [];
  } catch {
    return [];
  }
}

// Dynamically resolves ANY NSE/BSE F&O stock or index symbol to its Groww option chain slug
async function resolveIndianOptionSlug(symbol: string): Promise<ResolvedIndianSlug | null> {
  const staticSlug = INDIAN_OPTION_SLUGS[symbol];
  if (staticSlug) {
    return { slug: staticSlug };
  }

  const cached = resolvedSlugCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const baseTicker = symbol.replace(/\.(NS|BO)$/i, '').replace(/^\^/, '').toUpperCase();
  if (!baseTicker) return null;

  const hits = await queryGrowwSearch(baseTicker, 10);
  if (hits.length === 0) {
    resolvedSlugCache.set(symbol, { value: null, expiresAt: Date.now() + 5 * 60 * 1000 });
    return null;
  }

  let matched: ResolvedIndianSlug | null = null;

  // Priority 1: Exact NSE scrip code match (Stocks or Index)
  const exactNse = hits.find(
    (h) =>
      typeof h.search_id === 'string' &&
      h.search_id.length > 0 &&
      typeof h.nse_scrip_code === 'string' &&
      h.nse_scrip_code.toUpperCase() === baseTicker
  );
  if (exactNse?.search_id) {
    matched = { slug: exactNse.search_id, title: exactNse.title };
  }

  // Priority 2: Direct OPTION_CHAIN result matching ticker prefix (e.g. "MIDCPNIFTY option chain")
  if (!matched) {
    const exactOptionChain = hits.find(
      (h) =>
        h.entity_type === 'OPTION_CHAIN' &&
        typeof h.search_id === 'string' &&
        h.search_id.length > 0 &&
        typeof h.title === 'string' &&
        h.title.toUpperCase().startsWith(`${baseTicker} `)
    );
    if (exactOptionChain?.search_id) {
      matched = {
        slug: exactOptionChain.search_id,
        title: exactOptionChain.title?.replace(/\s+option chain$/i, ''),
      };
    }
  }

  // Priority 3: Exact BSE scrip code or Stock/Index title match
  if (!matched) {
    const fallbackStock = hits.find(
      (h) =>
        (h.entity_type === 'Stocks' || h.entity_type === 'Index') &&
        typeof h.search_id === 'string' &&
        h.search_id.length > 0 &&
        ((typeof h.bse_scrip_code === 'string' && h.bse_scrip_code.toUpperCase() === baseTicker) ||
          (typeof h.title === 'string' && h.title.toUpperCase() === baseTicker))
    );
    if (fallbackStock?.search_id) {
      matched = { slug: fallbackStock.search_id, title: fallbackStock.title };
    }
  }

  resolvedSlugCache.set(symbol, {
    value: matched,
    expiresAt: Date.now() + (matched ? 24 * 60 * 60 * 1000 : 5 * 60 * 1000),
  });
  return matched;
}

// Searchable directory for the Option Chain workspace (curated + live Indian F&O & US search)
export async function searchOptionDirectory(
  queryInput?: string,
  marketInput?: string
): Promise<OptionDirectoryItem[]> {
  const q = (queryInput ?? '').trim().toLowerCase();
  const market = (marketInput ?? 'ALL').toUpperCase();

  const base = OPTION_DIRECTORY.filter((item) => {
    if (market === 'IN' && item.market !== 'IN') return false;
    if (market === 'US' && item.market !== 'US') return false;
    return true;
  });

  if (!q) {
    return base;
  }

  const localMatches = base.filter(
    (item) =>
      item.symbol.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.sector.toLowerCase().includes(q)
  );

  if (q.length < 2) {
    return localMatches.slice(0, 30);
  }

  // Live lookup for ANY NSE F&O stock (Groww) and US optionable stock (Yahoo) not in curated directory
  const seen = new Set(localMatches.map((m) => m.symbol));
  const merged: OptionDirectoryItem[] = [...localMatches];

  const [growwHits, yahooHits] = await Promise.all([
    market !== 'US' ? queryGrowwSearch(q, 10) : Promise.resolve([]),
    market !== 'IN' ? searchSymbols(q) : Promise.resolve([]),
  ]);

  // Identify tickers that explicitly advertise an OPTION_CHAIN on Groww or NSE Stocks
  const optionChainSlugs = new Set(
    growwHits
      .filter((h) => h.entity_type === 'OPTION_CHAIN' && h.search_id)
      .map((h) => h.search_id as string)
  );

  for (const hit of growwHits) {
    if (hit.entity_type !== 'Stocks' && hit.entity_type !== 'Index') continue;
    const nseCode = (hit.nse_scrip_code ?? '').trim().toUpperCase();
    if (!nseCode) continue;

    const sym = hit.entity_type === 'Index' ? nseCode : `${nseCode}.NS`;
    if (seen.has(sym)) continue;
    if (!sanitizeSymbol(sym)) continue;

    // Cache the slug immediately so clicking it loads instantaneously
    if (hit.search_id) {
      resolvedSlugCache.set(sym, {
        value: { slug: hit.search_id, title: hit.title },
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
    }

    seen.add(sym);
    merged.push({
      symbol: sym,
      label: nseCode,
      name: hit.title ?? nseCode,
      category: hit.entity_type === 'Index' ? 'index' : 'stock',
      market: 'IN',
      exchange: 'NSE',
      sector: optionChainSlugs.has(hit.search_id ?? '') ? 'NSE F&O' : 'NSE Equity',
    });
  }

  for (const hit of yahooHits) {
    if (hit.assetClass !== 'equity' && hit.assetClass !== 'index') continue;
    if (market === 'US' && hit.market !== 'US') continue;
    if (market === 'IN' && hit.market !== 'IN') continue;
    if (hit.market === 'GLOBAL') continue;
    if (seen.has(hit.symbol)) continue;

    seen.add(hit.symbol);
    merged.push({
      symbol: hit.symbol,
      label: hit.symbol.replace(/\.(NS|BO)$/i, ''),
      name: hit.name,
      category: hit.assetClass === 'index' ? 'index' : 'stock',
      market: hit.market === 'IN' ? 'IN' : 'US',
      exchange: hit.exchange,
      sector: hit.sector || 'Equity',
    });
  }

  return merged.slice(0, 32);
}

// Standard Normal CDF (Abramowitz & Stegun approximation)
function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

function blackScholesPrice(
  isCall: boolean,
  spot: number,
  strike: number,
  tYears: number,
  rate: number,
  sigma: number
): number {
  if (tYears <= 0 || sigma <= 0 || spot <= 0 || strike <= 0) {
    return isCall ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  }
  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  if (isCall) {
    return spot * normCdf(d1) - strike * Math.exp(-rate * tYears) * normCdf(d2);
  }
  return strike * Math.exp(-rate * tYears) * normCdf(-d2) - spot * normCdf(-d1);
}

// Bisection IV solver + Black-Scholes Delta for NSE contracts lacking raw IV/Greeks
function estimateIvAndDelta(
  isCall: boolean,
  optionPrice: number,
  spot: number,
  strike: number,
  expiryIso: string,
  rate = 0.065
): { iv: number | null; delta: number | null } {
  if (optionPrice <= 0.05 || spot <= 0 || strike <= 0) {
    return { iv: null, delta: null };
  }

  const expiryMs = Date.parse(`${expiryIso}T10:00:00Z`);
  const diffDays = Number.isNaN(expiryMs)
    ? 7
    : Math.max(0.25, (expiryMs - Date.now()) / (1000 * 60 * 60 * 24));
  const tYears = diffDays / 365;

  const intrinsic = isCall ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  if (optionPrice <= intrinsic + 0.02) {
    return {
      iv: null,
      delta: isCall ? (spot > strike ? 0.99 : 0.01) : spot < strike ? -0.99 : -0.01,
    };
  }

  let lo = 0.03;
  let hi = 2.5;
  let mid = 0.25;
  for (let iter = 0; iter < 22; iter++) {
    mid = (lo + hi) / 2;
    const est = blackScholesPrice(isCall, spot, strike, tYears, rate, mid);
    if (est > optionPrice) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  const ivPct = round2(mid * 100);
  if (ivPct < 3 || ivPct > 240) {
    return { iv: null, delta: null };
  }

  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * mid * mid) * tYears) / (mid * sqrtT);
  const delta = round2(isCall ? normCdf(d1) : normCdf(d1) - 1);
  return { iv: ivPct, delta };
}

function computeSummary(rows: OptionChainRow[], spotPrice: number): OptionChainSummary {
  let totalCallOi = 0;
  let totalPutOi = 0;
  let totalCallVolume = 0;
  let totalPutVolume = 0;
  let maxCallOi = 0;
  let maxCallOiStrike: number | null = null;
  let maxPutOi = 0;
  let maxPutOiStrike: number | null = null;

  let atmRow: OptionChainRow | null = null;
  let minSpotDiff = Number.POSITIVE_INFINITY;

  for (const row of rows) {
    const diff = Math.abs(row.strike - spotPrice);
    if (diff < minSpotDiff) {
      minSpotDiff = diff;
      atmRow = row;
    }

    if (row.call) {
      totalCallOi += row.call.oi;
      totalCallVolume += row.call.volume;
      if (row.call.oi > maxCallOi) {
        maxCallOi = row.call.oi;
        maxCallOiStrike = row.strike;
      }
    }
    if (row.put) {
      totalPutOi += row.put.oi;
      totalPutVolume += row.put.volume;
      if (row.put.oi > maxPutOi) {
        maxPutOi = row.put.oi;
        maxPutOiStrike = row.strike;
      }
    }
  }

  const atmStrike = atmRow?.strike ?? Math.round(spotPrice);
  for (const row of rows) {
    row.isAtm = row.strike === atmStrike;
  }

  const pcr = totalCallOi > 0 ? round2(totalPutOi / totalCallOi) : 1;
  const pcrSignal: 'Bullish' | 'Neutral' | 'Bearish' =
    pcr >= 1.15 ? 'Bullish' : pcr <= 0.75 ? 'Bearish' : 'Neutral';

  // Compute Max Pain strike (strike where aggregate intrinsic payout to option buyers is minimized)
  let maxPain: number | null = null;
  if (rows.length > 0 && totalCallOi + totalPutOi > 0) {
    const sortedByDist = [...rows]
      .sort((a, b) => Math.abs(a.strike - spotPrice) - Math.abs(b.strike - spotPrice))
      .slice(0, 60);

    let minPainCost = Number.POSITIVE_INFINITY;
    for (const candidate of sortedByDist) {
      const s = candidate.strike;
      let totalCost = 0;
      for (const r of rows) {
        if (r.call && r.call.oi > 0 && s > r.strike) {
          totalCost += (s - r.strike) * r.call.oi;
        }
        if (r.put && r.put.oi > 0 && s < r.strike) {
          totalCost += (r.strike - s) * r.put.oi;
        }
      }
      if (totalCost < minPainCost) {
        minPainCost = totalCost;
        maxPain = s;
      }
    }
  }

  const atmCallLtp = atmRow?.call?.ltp ?? 0;
  const atmPutLtp = atmRow?.put?.ltp ?? 0;
  const atmStraddle =
    atmCallLtp > 0 && atmPutLtp > 0 ? round2(atmCallLtp + atmPutLtp) : null;
  const expectedMovePct =
    atmStraddle !== null && spotPrice > 0 ? round2((atmStraddle / spotPrice) * 100) : null;

  return {
    totalCallOi,
    totalPutOi,
    totalCallVolume,
    totalPutVolume,
    pcr,
    pcrSignal,
    maxPain,
    maxCallOiStrike,
    maxCallOi,
    maxPutOiStrike,
    maxPutOi,
    atmStrike,
    atmStraddle,
    expectedMovePct,
  };
}

interface GrowwOptionContract {
  strikePrice?: number;
  growwContractId?: string;
  marketLot?: number;
  ltp?: number;
  dayChange?: number;
  dayChangePerc?: number;
  openInterest?: number;
  prevOpenInterest?: number;
  volume?: number;
}

interface GrowwOptionChainPayload {
  livePrice?: {
    ltp?: number;
    value?: number;
    dayChange?: number;
    dayChangePerc?: number;
  };
  optionChain?: {
    expiryDetailsDto?: {
      expiryDates?: string[];
      currentExpiry?: string;
    };
    optionChains?: Array<{
      strikePrice?: number;
      callOption?: GrowwOptionContract;
      putOption?: GrowwOptionContract;
    }>;
  };
}

async function fetchIndianOptionChain(
  symbol: string,
  expiry?: string
): Promise<OptionChainResponse | null> {
  const resolved = await resolveIndianOptionSlug(symbol);
  if (!resolved) return null;

  const qs = expiry && EXPIRY_DATE_REGEX.test(expiry) ? `?expiry=${encodeURIComponent(expiry)}` : '';
  const url = `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
    resolved.slug
  )}${qs}`;

  try {
    const quoteSymbol =
      symbol === 'FINNIFTY'
        ? '^CNXFIN'
        : symbol === 'MIDCPNIFTY'
          ? '^NSEMDCP50'
          : symbol;

    const [res, quote] = await Promise.all([
      fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }),
      getQuote(quoteSymbol).catch(() => null),
    ]);

    if (!res.ok) return null;
    const data = (await res.json()) as GrowwOptionChainPayload;
    const rawChains = data?.optionChain?.optionChains ?? [];
    if (rawChains.length === 0) return null;

    const expiries = (data?.optionChain?.expiryDetailsDto?.expiryDates ?? []).filter((d) =>
      EXPIRY_DATE_REGEX.test(d)
    );
    const selectedExpiry =
      data?.optionChain?.expiryDetailsDto?.currentExpiry ?? expiries[0] ?? '';

    const spotPrice = round2(
      data?.livePrice?.value ?? data?.livePrice?.ltp ?? quote?.price ?? 0
    );
    const spotChange = round2(data?.livePrice?.dayChange ?? quote?.change ?? 0);
    const spotChangePercent = round2(data?.livePrice?.dayChangePerc ?? quote?.changePercent ?? 0);

    let lotSize = 1;
    const rows: OptionChainRow[] = [];

    for (const item of rawChains) {
      const strikeRaw = item.strikePrice ?? item.callOption?.strikePrice ?? item.putOption?.strikePrice;
      if (typeof strikeRaw !== 'number' || strikeRaw <= 0) continue;
      // Groww returns strikePrice in paise (x100)
      const strike = round2(strikeRaw / 100);

      const mapLeg = (c: GrowwOptionContract | undefined, isCall: boolean): OptionLeg | null => {
        if (!c) return null;
        if (typeof c.marketLot === 'number' && c.marketLot > 0) {
          lotSize = c.marketLot;
        }
        const ltp = round2(c.ltp ?? 0);
        const oi = Math.max(0, Math.round(c.openInterest ?? 0));
        const prevOi = Math.max(0, Math.round(c.prevOpenInterest ?? oi));
        const oiChange = oi - prevOi;
        const { iv, delta } = estimateIvAndDelta(isCall, ltp, spotPrice, strike, selectedExpiry);

        return {
          contractSymbol: c.growwContractId ?? `${symbol}-${strike}${isCall ? 'CE' : 'PE'}`,
          ltp,
          change: round2(c.dayChange ?? 0),
          changePercent: round2(c.dayChangePerc ?? 0),
          bid: null,
          ask: null,
          oi,
          oiChange,
          volume: Math.max(0, Math.round(c.volume ?? 0)),
          iv,
          delta,
          inTheMoney: isCall ? strike < spotPrice : strike > spotPrice,
        };
      };

      const call = mapLeg(item.callOption, true);
      const put = mapLeg(item.putOption, false);
      if (!call && !put) continue;

      rows.push({
        strike,
        isAtm: false,
        call,
        put,
      });
    }

    rows.sort((a, b) => a.strike - b.strike);
    const catalog = CATALOG_BY_SYMBOL.get(symbol);
    const dirEntry = OPTION_DIRECTORY.find((d) => d.symbol === symbol);
    const summary = computeSummary(rows, spotPrice);

    return {
      symbol,
      name: catalog?.name ?? dirEntry?.name ?? resolved.title ?? quote?.name ?? symbol,
      exchange: symbol === '^BSESN' || symbol === 'BANKEX' || symbol.endsWith('.BO') ? 'BSE' : 'NSE',
      market: 'IN',
      currency: 'INR',
      spotPrice,
      spotChange,
      spotChangePercent,
      lotSize,
      selectedExpiry,
      expiries,
      rows,
      summary,
      dataSource: 'live',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function getYahooCrumbAuth(): Promise<{ cookie: string; crumb: string } | null> {
  if (yahooAuthCache && yahooAuthCache.expiresAt > Date.now()) {
    return { cookie: yahooAuthCache.cookie, crumb: yahooAuthCache.crumb };
  }

  try {
    const cookieRes = await fetch('https://fc.yahoo.com', {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    const setCookies = cookieRes.headers.getSetCookie ? cookieRes.headers.getSetCookie() : [];
    const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
    if (!cookie) return null;

    const crumbRes = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      headers: { 'User-Agent': USER_AGENT, Cookie: cookie },
      signal: AbortSignal.timeout(4000),
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    if (!crumb) return null;

    yahooAuthCache = {
      cookie,
      crumb,
      expiresAt: Date.now() + 20 * 60 * 1000,
    };
    return { cookie, crumb };
  } catch {
    return null;
  }
}

interface YahooOptionContract {
  contractSymbol?: string;
  strike?: number;
  lastPrice?: number;
  change?: number;
  percentChange?: number;
  bid?: number;
  ask?: number;
  volume?: number;
  openInterest?: number;
  impliedVolatility?: number;
  inTheMoney?: boolean;
}

interface YahooOptionChainPayload {
  optionChain?: {
    result?: Array<{
      expirationDates?: number[];
      quote?: {
        shortName?: string;
        longName?: string;
        currency?: string;
        exchangeName?: string;
        regularMarketPrice?: number;
        regularMarketChange?: number;
        regularMarketChangePercent?: number;
      };
      options?: Array<{
        expirationDate?: number;
        calls?: YahooOptionContract[];
        puts?: YahooOptionContract[];
      }>;
    }>;
  };
}

function epochSecToIsoDate(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

async function fetchYahooOptionChain(
  symbol: string,
  expiry?: string
): Promise<OptionChainResponse | null> {
  const auth = await getYahooCrumbAuth();
  if (!auth) return null;

  const fetchRaw = async (dateSec?: number): Promise<YahooOptionChainPayload | null> => {
    const dateParam = dateSec ? `&date=${dateSec}` : '';
    const url = `https://query1.finance.yahoo.com/v7/finance/options/${encodeURIComponent(
      symbol
    )}?crumb=${encodeURIComponent(auth.crumb)}${dateParam}`;

    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Cookie: auth.cookie,
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    return (await res.json()) as YahooOptionChainPayload;
  };

  try {
    let payload = await fetchRaw();
    let result = payload?.optionChain?.result?.[0];
    if (!result) return null;

    const expEpochs = result.expirationDates ?? [];
    const expiries = expEpochs.map(epochSecToIsoDate);

    // If user requested a specific expiry date, re-query with that exact Yahoo epoch timestamp
    if (expiry && EXPIRY_DATE_REGEX.test(expiry)) {
      const targetEpoch = expEpochs.find((sec) => epochSecToIsoDate(sec) === expiry);
      const currentEpoch = result.options?.[0]?.expirationDate;
      if (targetEpoch && targetEpoch !== currentEpoch) {
        const nextPayload = await fetchRaw(targetEpoch);
        if (nextPayload?.optionChain?.result?.[0]) {
          result = nextPayload.optionChain.result[0];
        }
      }
    }

    const optBlock = result.options?.[0];
    if (!optBlock) return null;

    const selectedExpiry = optBlock.expirationDate
      ? epochSecToIsoDate(optBlock.expirationDate)
      : expiries[0] ?? '';

    const spotPrice = round2(result.quote?.regularMarketPrice ?? 0);
    const spotChange = round2(result.quote?.regularMarketChange ?? 0);
    const spotChangePercent = round2(result.quote?.regularMarketChangePercent ?? 0);

    const strikeMap = new Map<number, OptionChainRow>();

    const mapYahooLeg = (c: YahooOptionContract, isCall: boolean): OptionLeg => {
      const ltp = round2(c.lastPrice ?? 0);
      const strike = round2(c.strike ?? 0);
      const rawIv =
        typeof c.impliedVolatility === 'number' && Number.isFinite(c.impliedVolatility)
          ? round2(c.impliedVolatility * 100)
          : null;
      const estimated = estimateIvAndDelta(isCall, ltp, spotPrice, strike, selectedExpiry, 0.045);

      return {
        contractSymbol: c.contractSymbol ?? `${symbol}-${strike}${isCall ? 'C' : 'P'}`,
        ltp,
        change: round2(c.change ?? 0),
        changePercent: round2(c.percentChange ?? 0),
        bid: typeof c.bid === 'number' ? round2(c.bid) : null,
        ask: typeof c.ask === 'number' ? round2(c.ask) : null,
        oi: Math.max(0, Math.round(c.openInterest ?? 0)),
        oiChange: 0,
        volume: Math.max(0, Math.round(c.volume ?? 0)),
        iv: rawIv && rawIv > 0 && rawIv < 400 ? rawIv : estimated.iv,
        delta: estimated.delta,
        inTheMoney: Boolean(c.inTheMoney ?? (isCall ? strike < spotPrice : strike > spotPrice)),
      };
    };

    for (const c of optBlock.calls ?? []) {
      if (typeof c.strike !== 'number' || c.strike <= 0) continue;
      const strike = round2(c.strike);
      const row = strikeMap.get(strike) ?? { strike, isAtm: false, call: null, put: null };
      row.call = mapYahooLeg(c, true);
      strikeMap.set(strike, row);
    }

    for (const p of optBlock.puts ?? []) {
      if (typeof p.strike !== 'number' || p.strike <= 0) continue;
      const strike = round2(p.strike);
      const row = strikeMap.get(strike) ?? { strike, isAtm: false, call: null, put: null };
      row.put = mapYahooLeg(p, false);
      strikeMap.set(strike, row);
    }

    const rows = Array.from(strikeMap.values()).sort((a, b) => a.strike - b.strike);
    if (rows.length === 0) return null;

    const catalog = CATALOG_BY_SYMBOL.get(symbol);
    const dirEntry = OPTION_DIRECTORY.find((d) => d.symbol === symbol);
    const summary = computeSummary(rows, spotPrice);

    return {
      symbol,
      name: catalog?.name ?? dirEntry?.name ?? result.quote?.shortName ?? result.quote?.longName ?? symbol,
      exchange: catalog?.exchange ?? dirEntry?.exchange ?? result.quote?.exchangeName ?? 'OPRA',
      market: catalog?.market ?? 'US',
      currency: result.quote?.currency ?? catalog?.currency ?? 'USD',
      spotPrice,
      spotChange,
      spotChangePercent,
      lotSize: 100,
      selectedExpiry,
      expiries,
      rows,
      summary,
      dataSource: 'live',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function getOptionChain(
  symbolInput: string,
  expiryInput?: string
): Promise<OptionChainResponse | null> {
  const symbol = sanitizeSymbol(symbolInput);
  if (!symbol) return null;

  const expiry =
    expiryInput && EXPIRY_DATE_REGEX.test(expiryInput.trim())
      ? expiryInput.trim()
      : undefined;

  const cacheKey = `${symbol}:${expiry ?? 'default'}`;
  const cached = chainCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let data: OptionChainResponse | null = null;
  if (isLikelyIndianSymbol(symbol)) {
    data = await fetchIndianOptionChain(symbol, expiry);
  } else {
    data = await fetchYahooOptionChain(symbol, expiry);
    // Fallback: if a user passes an unsuffixed Indian F&O symbol (e.g. RELIANCE, AXISBANK), resolve via NSE F&O
    if (!data && !symbol.includes('.') && !symbol.startsWith('^') && !symbol.includes('=')) {
      data = await fetchIndianOptionChain(`${symbol}.NS`, expiry);
    }
  }

  if (data) {
    chainCache.set(cacheKey, { value: data, expiresAt: Date.now() + 15000 });
  }
  return data;
}
