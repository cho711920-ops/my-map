import {expect} from '@playwright/test';

// Since v183 the real building drawer is compact. Verify it first, then exercise
// the retained dossier renderers separately with the same selected original.
// Only the two synchronous layout choices are overridden. Address, amounts,
// original selection, event handlers, loading and calculations are unchanged.
export async function exerciseBuildingDossier(page) {
  const drawer = page.locator('#unifiedDetailDrawerV8');
  await expect(drawer).toHaveAttribute('data-building-compact-v183','');
  await expect(drawer.locator('.building-areas-v183')).toBeVisible();
  await expect(drawer.locator('.building-money-grid-v183')).toBeVisible();
  await expect(drawer.locator('.sale-dossier-nav-v3,.sale-public-review-v6,[data-building-basics-v84]')).toHaveCount(0);
  await drawer.evaluate(element => {
    const {propertyId, originalId} = element.__detailPresentationV2;
    for (const [component, method] of [[window.JSSalePropertyWorkspaceV3, 'mountDetail'],[window.JSWideDetailV26, 'mount']]) {
      const render = component[method];
      component[method] = function(root, item) {
        const trade = window.JSListingTradeV1;
        const classify = trade.isBuildingSale;
        if (!item || !classify(item)) return render.call(this,root,item);
        trade.isBuildingSale = candidate => candidate !== item && classify(candidate);
        try { return render.call(this,root,item); }
        finally { trade.isBuildingSale = classify; }
      };
    }
    window.JSUnifiedListingsV8.open(encodeURIComponent(propertyId),encodeURIComponent(originalId || ''));
  });
  await expect(drawer).not.toHaveAttribute('data-building-compact-v183','');
  await expect(drawer.locator('[data-building-basics-v84]')).toBeVisible();
  return drawer;
}
