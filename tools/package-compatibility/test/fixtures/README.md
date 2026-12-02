# WooCommerce and Jetpack compatibility regressions

Run the fixture suite from the Gutenberg checkout.

```sh
npm run test:unit -- tools/package-compatibility/test/pr-regressions.test.ts --project=node
```

Each fixture supplies small JavaScript package artifacts to the same peer-range checker used by the CLI. The runtime tests run broken and working configurations in isolated Node processes. They model the parts of WordPress registration, the plugin build, and the package resolver relevant to each failure. Fixture release labels identify the inputs to the test and can be synthetic. Full plugin builds and WordPress browser behavior require separate verification.

Read the status for the specific provider version in the report’s `checked` list. A dependency can have a verified minimum even when an older release fails.

| Regression | Static checker result | PR evidence |
| --- | --- | --- |
| DataViews 17.2 loads rich-text without the private export or with only part of its lock | The release without a lock call (7.33.2) is unverified. The incomplete lock fails in 7.50.0, and the complete lock passes in 7.51.0. The runtime fails with both older releases. | [WooCommerce #67369](https://github.com/woocommerce/woocommerce/pull/67369), [#66758](https://github.com/woocommerce/woocommerce/pull/66758), [#66781](https://github.com/woocommerce/woocommerce/pull/66781), [Jetpack #50908](https://github.com/Automattic/jetpack/pull/50908) |
| The rich-text polyfill unlocks compose’s delegated listener from an older provider | The older external compose release is unverified because it has no lock call. The replacement passes, and the runtime reproduces the failure with the older release. | [Jetpack #50908](https://github.com/Automattic/jetpack/pull/50908) |
| The dashboard calls a public `ThemeProvider` that the older theme exposes only privately | **Caught** for the unguarded call. The guarded call is unverified even though the runtime fallback works. | [Jetpack #50515](https://github.com/Automattic/jetpack/pull/50515), [#50676](https://github.com/Automattic/jetpack/pull/50676), [#51847](https://github.com/Automattic/jetpack/pull/51847), [#53880](https://github.com/Automattic/jetpack/pull/53880), [#50309](https://github.com/Automattic/jetpack/pull/50309) |
| Core’s widget-primitives wins registration and lacks `useWidgetIdentity` | **Caught** when comparing the Core provider’s exports. Which provider wins registration remains a runtime check. | [Jetpack #54834](https://github.com/Automattic/jetpack/pull/54834) |
| The active private API allowlist rejects Views or the widget dashboard | All releases export the opt-in function. The runtime probe checks which allowlist accepts each caller. | [Jetpack #47905](https://github.com/Automattic/jetpack/pull/47905), [#47956](https://github.com/Automattic/jetpack/pull/47956), [#49793](https://github.com/Automattic/jetpack/pull/49793) |
| The Jest resolver picks an older core-data with incompatible opt-in consent | Both core-data releases pass the preset’s export check. The opt-in export check also passes. The runtime probe catches the consent mismatch. | [WooCommerce #69261](https://github.com/woocommerce/woocommerce/pull/69261) |
| Rich-text locks its APIs with a second private API registry | Both copies expose the required API and the rich-text release passes. The runtime probe throws when it tries to unlock across copies. | [WooCommerce #67369](https://github.com/woocommerce/woocommerce/pull/67369), [Jetpack #49859](https://github.com/Automattic/jetpack/pull/49859) |
| The browser never loads a bundle that depends on an unregistered `wp-ui` or `wp-theme` handle | **Missed.** The checked exports can exist in the package while the runtime handle is absent. | [Jetpack #47727](https://github.com/Automattic/jetpack/pull/47727), [#47728](https://github.com/Automattic/jetpack/pull/47728), [#49859](https://github.com/Automattic/jetpack/pull/49859), [#50291](https://github.com/Automattic/jetpack/pull/50291), [#50557](https://github.com/Automattic/jetpack/pull/50557), [#50587](https://github.com/Automattic/jetpack/pull/50587) |
| Settings load two bundled WordPress UI copies | **Missed.** The runtime probe models separate UI contexts and confirms the deduplicated control works. | [WooCommerce #69932](https://github.com/woocommerce/woocommerce/pull/69932) |
| Charts evaluates an opaque CommonJS React shim in a script module | **Missed.** React is outside the checker’s WordPress dependency scope. | [Jetpack #50721](https://github.com/Automattic/jetpack/pull/50721), [#50796](https://github.com/Automattic/jetpack/pull/50796), [#51016](https://github.com/Automattic/jetpack/pull/51016) |
| WordPress 7.1’s core-data misses the preloaded site payload | **Missed.** The export check passes while the wrong preload key sends the runtime down the failing request path. | [Jetpack #54396](https://github.com/Automattic/jetpack/pull/54396) |
| The older boot exports `initSinglePage` but ignores `initModules` | **Missed.** Both releases pass the export check. | [Jetpack #50309](https://github.com/Automattic/jetpack/pull/50309) |
| The strict install rejects Theme 2 because of a narrower optional peer range | The checker reports the existing range and sees a compatible export. The fixture evaluates the declared range separately to reproduce the install rejection. | [Jetpack #51654](https://github.com/Automattic/jetpack/pull/51654) |

[WooCommerce #65750](https://github.com/woocommerce/woocommerce/pull/65750) describes a version-matrix test harness. The fixture for [#69261](https://github.com/woocommerce/woocommerce/pull/69261) covers the related version-resolution failure.
