# DiscoveryResult


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**type** | **any** |  | [default to undefined]
**id** | **string** |  | [default to undefined]
**slug** | **string** |  | [default to undefined]
**name** | [**Text**](Text.md) |  | [default to undefined]
**description** | [**Text**](Text.md) |  | [default to undefined]
**image_url** | **string** |  | [default to undefined]
**availability** | [**DiscoveryProductAvailability**](DiscoveryProductAvailability.md) |  | [default to undefined]
**restaurant** | [**DiscoveryRestaurantRef**](DiscoveryRestaurantRef.md) |  | [default to undefined]
**price** | [**Price**](Price.md) |  | [default to undefined]
**requires_choices** | **boolean** |  | [optional] [default to undefined]

## Example

```typescript
import { DiscoveryResult } from '@bloombite/catalog-client';

const instance: DiscoveryResult = {
    type,
    id,
    slug,
    name,
    description,
    image_url,
    availability,
    restaurant,
    price,
    requires_choices,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
