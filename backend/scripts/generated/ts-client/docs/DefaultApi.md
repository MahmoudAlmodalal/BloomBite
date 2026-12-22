# DefaultApi

All URIs are relative to */api/v1*

|Method | HTTP request | Description|
|------------- | ------------- | -------------|
|[**calculateProduct**](#calculateproduct) | **POST** /restaurants/{restaurant_id}/products/{item_id}/calculate | Validate selections and calculate the current total|
|[**getMenuAvailability**](#getmenuavailability) | **GET** /restaurants/{restaurant_id}/availability | Check current ordering restrictions without hiding published dishes|
|[**getProduct**](#getproduct) | **GET** /restaurants/{restaurant_id}/products/{item_id} | Read one published dish with choices and availability|
|[**getRestaurant**](#getrestaurant) | **GET** /restaurants/{slug} | Read a visible restaurant with its ordered menu|
|[**listRestaurants**](#listrestaurants) | **GET** /restaurants | List visible restaurants in display order|
|[**searchDiscovery**](#searchdiscovery) | **GET** /discovery/search | Search published restaurants and dishes in Arabic and English|

# **calculateProduct**
> CalculationTotal calculateProduct(calculationRequest)

This preview does not reserve stock, issue a quote or place an order.

### Example

```typescript
import {
    DefaultApi,
    Configuration,
    CalculationRequest
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

let restaurantId: string; // (default to undefined)
let itemId: string; // (default to undefined)
let calculationRequest: CalculationRequest; //

const { status, data } = await apiInstance.calculateProduct(
    restaurantId,
    itemId,
    calculationRequest
);
```

### Parameters

|Name | Type | Description  | Notes|
|------------- | ------------- | ------------- | -------------|
| **calculationRequest** | **CalculationRequest**|  | |
| **restaurantId** | [**string**] |  | defaults to undefined|
| **itemId** | [**string**] |  | defaults to undefined|


### Return type

**CalculationTotal**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: application/json
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Exact total for the selected options and quantity |  * Cache-Control -  <br>  |
|**400** | Invalid quantity, selection or malformed JSON |  -  |
|**404** | No visible product for this restaurant and item pair |  * Cache-Control -  <br>  |
|**415** | Expected application/json |  -  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **getMenuAvailability**
> MenuAvailability getMenuAvailability()


### Example

```typescript
import {
    DefaultApi,
    Configuration
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

let restaurantId: string; // (default to undefined)

const { status, data } = await apiInstance.getMenuAvailability(
    restaurantId
);
```

### Parameters

|Name | Type | Description  | Notes|
|------------- | ------------- | ------------- | -------------|
| **restaurantId** | [**string**] |  | defaults to undefined|


### Return type

**MenuAvailability**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: Not defined
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Current schedule, pause and stock restrictions |  * Cache-Control -  <br>  |
|**404** | Restaurant missing or not visible |  * Cache-Control -  <br>  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **getProduct**
> Product getProduct()


### Example

```typescript
import {
    DefaultApi,
    Configuration
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

let restaurantId: string; // (default to undefined)
let itemId: string; // (default to undefined)

const { status, data } = await apiInstance.getProduct(
    restaurantId,
    itemId
);
```

### Parameters

|Name | Type | Description  | Notes|
|------------- | ------------- | ------------- | -------------|
| **restaurantId** | [**string**] |  | defaults to undefined|
| **itemId** | [**string**] |  | defaults to undefined|


### Return type

**Product**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: Not defined
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Published product |  * Cache-Control -  <br>  |
|**404** | No visible product for this restaurant and item pair |  * Cache-Control -  <br>  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **getRestaurant**
> RestaurantDetail getRestaurant()

Includes visible sections even if empty. Excludes hidden sections and their items.

### Example

```typescript
import {
    DefaultApi,
    Configuration
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

let slug: string; //Published slug, checked after path decoding and without normalization. (default to undefined)

const { status, data } = await apiInstance.getRestaurant(
    slug
);
```

### Parameters

|Name | Type | Description  | Notes|
|------------- | ------------- | ------------- | -------------|
| **slug** | [**string**] | Published slug, checked after path decoding and without normalization. | defaults to undefined|


### Return type

**RestaurantDetail**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: Not defined
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Restaurant with its visible sections and items |  * Cache-Control -  <br>  |
|**400** | Invalid restaurant slug |  * Cache-Control -  <br>  |
|**404** | Restaurant missing or not visible |  * Cache-Control -  <br>  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **listRestaurants**
> RestaurantList listRestaurants()

Returns an empty items array when no restaurants are visible.

### Example

```typescript
import {
    DefaultApi,
    Configuration
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

const { status, data } = await apiInstance.listRestaurants();
```

### Parameters
This endpoint does not have any parameters.


### Return type

**RestaurantList**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: Not defined
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Visible restaurants, possibly empty |  * Cache-Control -  <br>  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **searchDiscovery**
> DiscoveryResponse searchDiscovery()

Returns distinct restaurant and product targets ranked deterministically and capped by limit. Matches names in both languages after Arabic spelling normalization. Hidden or unlisted records never appear. When latitude and longitude are both supplied, only restaurants with an available delivery option covering the point are returned. Closed restaurants and sold-out dishes are included with availability flags.

### Example

```typescript
import {
    DefaultApi,
    Configuration
} from '@bloombite/catalog-client';

const configuration = new Configuration();
const apiInstance = new DefaultApi(configuration);

let q: string; //Search terms in Arabic or English, 1 to 80 characters after trimming. (default to undefined)
let latitude: string; //Selected delivery point latitude, required with longitude. (optional) (default to undefined)
let longitude: string; //Selected delivery point longitude, required with latitude. (optional) (default to undefined)
let minPrice: string; //Inclusive minimum product price (0.00 to 9999999999.99). When set, only products are returned. (optional) (default to undefined)
let maxPrice: string; //Inclusive maximum product price (0.00 to 9999999999.99). When set, only products are returned. (optional) (default to undefined)
let sort: 'relevance' | 'price_asc' | 'price_desc'; //Result sort order applied before pagination with deterministic tie-breaking. Rating sort is withheld until verified reviews exist. (optional) (default to 'relevance')
let limit: number; //Maximum number of ranked targets to return per page. (optional) (default to 20)
let offset: number; //Zero-based offset into the filtered, sorted result set. (optional) (default to 0)

const { status, data } = await apiInstance.searchDiscovery(
    q,
    latitude,
    longitude,
    minPrice,
    maxPrice,
    sort,
    limit,
    offset
);
```

### Parameters

|Name | Type | Description  | Notes|
|------------- | ------------- | ------------- | -------------|
| **q** | [**string**] | Search terms in Arabic or English, 1 to 80 characters after trimming. | defaults to undefined|
| **latitude** | [**string**] | Selected delivery point latitude, required with longitude. | (optional) defaults to undefined|
| **longitude** | [**string**] | Selected delivery point longitude, required with latitude. | (optional) defaults to undefined|
| **minPrice** | [**string**] | Inclusive minimum product price (0.00 to 9999999999.99). When set, only products are returned. | (optional) defaults to undefined|
| **maxPrice** | [**string**] | Inclusive maximum product price (0.00 to 9999999999.99). When set, only products are returned. | (optional) defaults to undefined|
| **sort** | [**&#39;relevance&#39; | &#39;price_asc&#39; | &#39;price_desc&#39;**]**Array<&#39;relevance&#39; &#124; &#39;price_asc&#39; &#124; &#39;price_desc&#39;>** | Result sort order applied before pagination with deterministic tie-breaking. Rating sort is withheld until verified reviews exist. | (optional) defaults to 'relevance'|
| **limit** | [**number**] | Maximum number of ranked targets to return per page. | (optional) defaults to 20|
| **offset** | [**number**] | Zero-based offset into the filtered, sorted result set. | (optional) defaults to 0|


### Return type

**DiscoveryResponse**

### Authorization

No authorization required

### HTTP request headers

 - **Content-Type**: Not defined
 - **Accept**: application/json


### HTTP response details
| Status code | Description | Response headers |
|-------------|-------------|------------------|
|**200** | Ranked restaurant and product targets, possibly empty |  * Cache-Control -  <br>  |
|**400** | Invalid query, location pair, price bounds, sort, limit or offset |  -  |
|**500** | Unexpected catalog service error |  * Cache-Control -  <br>  |
|**503** | Catalog data temporarily unavailable |  * Cache-Control -  <br>  |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

