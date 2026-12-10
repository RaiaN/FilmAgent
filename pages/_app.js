import '../styles/globals.css';
import "@arco-design/web-react/dist/css/arco.css";
import { ConfigProvider } from '@arco-design/web-react';
import enUS from '@arco-design/web-react/lib/locale/en-US';

// Every built-in label of the UI library (dialog buttons, empty lists, pickers) reads in English.
export default function App({ Component, pageProps }) {
  return <ConfigProvider locale={enUS}><Component {...pageProps} /></ConfigProvider>;
}
