# WooCommerce and Jetpack compatibility regressions

Run the fixture suite from the Gutenberg checkout.

```sh
npm run test:unit -- tools/package-compatibility/test/pr-regressions.test.ts --project=node
```

Each fixture supplies small JavaScript package artifacts to the same peer-range checker used by the CLI. The runtime tests run broken and working configurations in isolated Node processes. They model the parts of WordPress registration, the plugin build, and the package resolver relevant to each failure. Fixture release labels identify the inputs to the test and can be synthetic. Full plugin builds and WordPress browser behavior require separate verification.

Read the status for the specific provider version in the report’s `checked` list. A dependency can have a verified minimum even when an older release fails.

| Regression | Static checker result | PR evidence |
| --- | --- | --- |
| The dashboard calls a public `ThemeProvider` that the older theme exposes only privately | **Caught** for the unguarded call. The guarded call is unverified even though the runtime fallback works. | [Jetpack #50515](https://github.com/Automattic/jetpack/pull/50515), [#50676](https://github.com/Automattic/jetpack/pull/50676), [#51847](https://github.com/Automattic/jetpack/pull/51847), [#53880](https://github.com/Automattic/jetpack/pull/53880), [#50309](https://github.com/Automattic/jetpack/pull/50309) |
| Core’s widget-primitives wins registration and lacks `useWidgetIdentity` | **Caught** when comparing the Core provider’s exports. Which provider wins registration remains a runtime check. | [Jetpack #54834](https://github.com/Automattic/jetpack/pull/54834) |
| The browser never loads a bundle that depends on an unregistered `wp-ui` or `wp-theme` handle | **Missed.** The checked exports can exist in the package while the runtime handle is absent. | [Jetpack #47727](https://github.com/Automattic/jetpack/pull/47727), [#47728](https://github.com/Automattic/jetpack/pull/47728), [#49859](https://github.com/Automattic/jetpack/pull/49859), [#50291](https://github.com/Automattic/jetpack/pull/50291), [#50557](https://github.com/Automattic/jetpack/pull/50557), [#50587](https://github.com/Automattic/jetpack/pull/50587) |
| Settings load two bundled WordPress UI copies | **Missed.** The runtime probe models separate UI contexts and confirms the deduplicated control works. | [WooCommerce #69932](https://github.com/woocommerce/woocommerce/pull/69932) |
| Charts evaluates an opaque CommonJS React shim in a script module | **Missed.** React is outside the checker’s WordPress dependency scope. | [Jetpack #50721](https://github.com/Automattic/jetpack/pull/50721), [#50796](https://github.com/Automattic/jetpack/pull/50796), [#51016](https://github.com/Automattic/jetpack/pull/51016) |
| WordPress 7.1’s core-data misses the preloaded site payload | **Missed.** The export check passes while the wrong preload key sends the runtime down the failing request path. | [Jetpack #54396](https://github.com/Automattic/jetpack/pull/54396) |
| The older boot exports `initSinglePage` but ignores `initModules` | **Missed.** Both releases pass the export check. | [Jetpack #50309](https://github.com/Automattic/jetpack/pull/50309) |
| The strict install rejects Theme 2 because of a narrower optional peer range | The checker reports the existing range and sees a compatible export. The fixture evaluates the declared range separately to reproduce the install rejection. | [Jetpack #51654](https://github.com/Automattic/jetpack/pull/51654) |
