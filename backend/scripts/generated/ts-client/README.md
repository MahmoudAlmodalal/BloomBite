## @bloombite/catalog-client@1.2.0

This generator creates TypeScript/JavaScript client that utilizes [axios](https://github.com/axios/axios). The generated Node module can be used in the following environments:

Environment
* Node.js
* Webpack
* Browserify

Language level
* ES5 - you must have a Promises/A+ library installed
* ES6

Module system
* CommonJS
* ES6 module system

It can be used in both TypeScript and JavaScript. In TypeScript, the definition will be automatically resolved via `package.json`. ([Reference](https://www.typescriptlang.org/docs/handbook/declaration-files/consumption.html))

### Building

To build and compile the typescript sources to javascript use:
```
npm install
npm run build
```

### Publishing

First build the package then run `npm publish`

### Consuming

navigate to the folder of your consuming project and run one of the following commands.

_published:_

```
npm install @bloombite/catalog-client@1.2.0 --save
```

_unPublished (not recommended):_

```
npm install PATH_TO_GENERATED_PACKAGE --save
```

### Documentation for API Endpoints

All URIs are relative to */api/v1*

Class | Method | HTTP request | Description
------------ | ------------- | ------------- | -------------
*DefaultApi* | [**calculateProduct**](docs/DefaultApi.md#calculateproduct) | **POST** /restaurants/{restaurant_id}/products/{item_id}/calculate | Validate selections and calculate the current total
*DefaultApi* | [**getMenuAvailability**](docs/DefaultApi.md#getmenuavailability) | **GET** /restaurants/{restaurant_id}/availability | Check current ordering restrictions without hiding published dishes
*DefaultApi* | [**getProduct**](docs/DefaultApi.md#getproduct) | **GET** /restaurants/{restaurant_id}/products/{item_id} | Read one published dish with choices and availability
*DefaultApi* | [**getRestaurant**](docs/DefaultApi.md#getrestaurant) | **GET** /restaurants/{slug} | Read a visible restaurant with its ordered menu
*DefaultApi* | [**listRestaurants**](docs/DefaultApi.md#listrestaurants) | **GET** /restaurants | List visible restaurants in display order
*DefaultApi* | [**searchDiscovery**](docs/DefaultApi.md#searchdiscovery) | **GET** /discovery/search | Search published restaurants and dishes in Arabic and English


### Documentation For Models

 - [CalculationRequest](docs/CalculationRequest.md)
 - [CalculationRequestSelectionsInner](docs/CalculationRequestSelectionsInner.md)
 - [CalculationTotal](docs/CalculationTotal.md)
 - [ChoiceGroup](docs/ChoiceGroup.md)
 - [ChoiceGroupChoicesInner](docs/ChoiceGroupChoicesInner.md)
 - [DiscoveryAvailability](docs/DiscoveryAvailability.md)
 - [DiscoveryProductAvailability](docs/DiscoveryProductAvailability.md)
 - [DiscoveryProductTarget](docs/DiscoveryProductTarget.md)
 - [DiscoveryResponse](docs/DiscoveryResponse.md)
 - [DiscoveryRestaurantRef](docs/DiscoveryRestaurantRef.md)
 - [DiscoveryRestaurantTarget](docs/DiscoveryRestaurantTarget.md)
 - [DiscoveryResult](docs/DiscoveryResult.md)
 - [ErrorEnvelope](docs/ErrorEnvelope.md)
 - [ErrorEnvelopeError](docs/ErrorEnvelopeError.md)
 - [InlineObject](docs/InlineObject.md)
 - [InlineObjectAllOfError](docs/InlineObjectAllOfError.md)
 - [MenuAvailability](docs/MenuAvailability.md)
 - [MenuItem](docs/MenuItem.md)
 - [MenuSection](docs/MenuSection.md)
 - [Price](docs/Price.md)
 - [Product](docs/Product.md)
 - [ProductAllOfAvailability](docs/ProductAllOfAvailability.md)
 - [Restaurant](docs/Restaurant.md)
 - [RestaurantDetail](docs/RestaurantDetail.md)
 - [RestaurantList](docs/RestaurantList.md)
 - [SearchDiscovery400Response](docs/SearchDiscovery400Response.md)
 - [SearchDiscovery400ResponseAllOfError](docs/SearchDiscovery400ResponseAllOfError.md)
 - [Text](docs/Text.md)


<a id="documentation-for-authorization"></a>
## Documentation For Authorization

Endpoints do not require authorization.

