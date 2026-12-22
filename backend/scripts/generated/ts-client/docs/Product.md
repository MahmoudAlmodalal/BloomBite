# Product


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**id** | **string** |  | [default to undefined]
**name** | [**Text**](Text.md) |  | [default to undefined]
**description** | [**Text**](Text.md) |  | [default to undefined]
**price** | [**Price**](Price.md) |  | [default to undefined]
**image_url** | **string** |  | [default to undefined]
**restaurant_id** | **string** |  | [default to undefined]
**revision** | **string** | Opaque identifier for the current product content and availability | [default to undefined]
**availability** | [**ProductAllOfAvailability**](ProductAllOfAvailability.md) |  | [default to undefined]
**groups** | [**Array&lt;ChoiceGroup&gt;**](ChoiceGroup.md) |  | [default to undefined]

## Example

```typescript
import { Product } from '@bloombite/catalog-client';

const instance: Product = {
    id,
    name,
    description,
    price,
    image_url,
    restaurant_id,
    revision,
    availability,
    groups,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
