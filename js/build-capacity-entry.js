/* 첫 화면에는 이 작은 파일만 싣는다. 나머지는 메뉴를 처음 누를 때 받는다. */
(function () {
  "use strict";
  const version = "4";
  let ready = null;
  const load = (tag, props) => new Promise((resolve, reject) => {
    const node = Object.assign(document.createElement(tag), props);
    node.onload = resolve;
    node.onerror = () => { node.remove(); reject(new Error("load")); };
    document.head.append(node);
  });
  async function prepare() {
    await Promise.all([
      load("link", { rel: "stylesheet", href: `css/${document.documentElement.dataset.ui === "new" ? "new-theme-" : ""}build-capacity.css?v=${version}` }),
      load("script", { src: `js/build-capacity-core.js?v=${version}` })
    ]);
    await load("script", { src: `js/build-capacity-lookup.js?v=${version}` });
    await load("script", { src: `js/build-capacity-ui.js?v=${version}` });
    window.JSBuildCapacity.configure({ lookup: window.JSBuildCapacityLookup.lookup });
  }
  window.openBuildCapacity = async function (address, options) {
    try {
      ready ||= prepare();
      await ready;
      if (options?.wanted && !options.wanted()) return;
      window.JSBuildCapacity.open(address ? { address } : undefined, options);
    } catch (_) {
      ready = null;
      if (options?.host) return options.host.dispatchEvent(new Event("bc-close"));
      window.alert("계산기를 불러오지 못했습니다. 잠시 후 다시 눌러 주세요.");
    }
  };
})();
