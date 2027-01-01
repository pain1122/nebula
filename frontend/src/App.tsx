//import Scss
import './assets/scss/themes.scss';
import './assets/scss/site-appearance.scss';

//imoprt Route
import Route from './Routes';
import { SiteAppearanceProvider } from './modules/checkupino/settings/SiteAppearance';

function App() {
  return (
    <SiteAppearanceProvider>
      <Route />
    </SiteAppearanceProvider>
  );
}

export default App;
