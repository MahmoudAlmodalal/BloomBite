# MenuAvailability


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**open** | **boolean** | Whether the local schedule allows service now | [default to undefined]
**paused** | **boolean** |  | [default to undefined]
**sold_out** | **Set&lt;string&gt;** | IDs of currently visible dishes marked sold out | [default to undefined]

## Example

```typescript
import { MenuAvailability } from '@bloombite/catalog-client';

const instance: MenuAvailability = {
    open,
    paused,
    sold_out,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
